import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Phase 19 (paramètres), jeu de données fictif :
 * - réglage des tâches planifiées (intervalle, heure quotidienne, activation) ;
 * - exclusions d'utilisateurs et de bibliothèques : statistiques reconstruites, historique intact ;
 * - masquage d'une lecture : hors statistiques et caché par défaut de l'historique, réversible ;
 * - masquage en lot et suppression définitive de lectures (événements compris) ;
 * - informations sur l'application.
 */

const id = (prefix: string) => prefix.padEnd(32, '0');
const [L1, L2, L_BOOKS, U1, U2, M1, M2] = ['a1', 'a2', 'a3', 'b1', 'b2', 'c1', 'c2'].map(id) as [string, string, string, string, string, string, string];

const MINUTE = 60_000;
const TICKS_PER_MINUTE = MINUTE * 10_000;
const NOW = new Date('2026-11-23T12:00:00.000Z');
const PASSWORD = 'secours-tres-long-123';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const TABLES = [
  'stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'users', 'libraries',
  'app_settings', 'sync_runs', 'sync_jobs', 'auth_sessions',
];

let deps: AppDependencies;
let app: Express;
let cookie: string;
let sessionIds: number[];

beforeAll(async () => {
  const config = loadTestConfig();
  deps = buildDependencies(config, logger, db, { now: () => NOW });
  app = createApp(deps);
});

beforeEach(async () => {
  await truncate(db, TABLES);
  await seed();
  await deps.statsUpdater.rebuildAll();
  // Créée au démarrage du planificateur en production (non démarré ici).
  await deps.syncRepository.ensureJob('stats_rebuild', 24 * 60, 4);
  await ensureTestAccount(db, 'secours', PASSWORD);
  const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
  cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
});

afterAll(() => db.destroy());

const get = (path: string) => request(app).get(`/api/v1${path}`).set('Cookie', cookie);
const patch = (path: string, body: unknown) => request(app).patch(`/api/v1${path}`).set(CSRF).set('Cookie', cookie).send(body as object);
const post = (path: string, body: unknown) => request(app).post(`/api/v1${path}`).set(CSRF).set('Cookie', cookie).send(body as object);
const del = (path: string) => request(app).delete(`/api/v1${path}`).set(CSRF).set('Cookie', cookie);
const put = (path: string, body: unknown) => request(app).put(`/api/v1${path}`).set(CSRF).set('Cookie', cookie).send(body as object);
const watchCount = async () => ((await get('/stats/overview')).body as { totals: { watchCount: number } }).totals.watchCount;
const historyTotal = async (query = '') => ((await get(`/history${query}`)).body as { total: number }).total;

async function seed(): Promise<void> {
  const seen = { first_seen_at: NOW, last_synced_at: NOW };
  await db
    .insertInto('libraries')
    .values([
      { id: L1, name: 'Films', collection_type: 'movies', ...seen },
      { id: L2, name: 'Documentaires', collection_type: 'movies', ...seen },
      { id: L_BOOKS, name: 'Livres', collection_type: 'books', ...seen },
    ])
    .execute();
  await db
    .insertInto('users')
    .values([
      { id: U1, name: 'Alice', is_administrator: 1, ...seen },
      { id: U2, name: 'Bruno', ...seen },
    ])
    .execute();
  await db
    .insertInto('media_items')
    .values([
      { id: M1, type: 'Movie', name: 'Film un', library_id: L1, runtime_ticks: 100 * TICKS_PER_MINUTE, ...seen },
      { id: M2, type: 'Movie', name: 'Documentaire', library_id: L2, runtime_ticks: 100 * TICKS_PER_MINUTE, ...seen },
    ])
    .execute();
  const session = (n: number, user: string, item: string, library: string, start: string, playMinutes: number) => {
    const startedAt = new Date(start);
    const endedAt = new Date(startedAt.getTime() + playMinutes * MINUTE);
    return {
      uid: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      source: 'websocket' as const,
      user_id: user,
      item_id: item,
      library_id: library,
      started_at: startedAt,
      ended_at: endedAt,
      last_event_at: endedAt,
      state: 'ended' as const,
      end_reason: 'stopped' as const,
      play_duration_ms: playMinutes * MINUTE,
      max_position_ticks: playMinutes * TICKS_PER_MINUTE,
      runtime_ticks: 100 * TICKS_PER_MINUTE,
    };
  };
  await db
    .insertInto('playback_sessions')
    .values([
      session(1, U1, M1, L1, '2026-11-20T19:00:00Z', 60),
      session(2, U2, M1, L1, '2026-11-21T19:00:00Z', 50),
      session(3, U1, M2, L2, '2026-11-22T19:00:00Z', 40),
    ])
    .execute();
  sessionIds = (await db.selectFrom('playback_sessions').select('id').orderBy('id').execute()).map((row) => row.id);
  await db
    .insertInto('playback_events')
    .values(
      sessionIds.map((sessionId, index) => ({
        event_uid: `evenement-parametres-${index}`.padEnd(40, '0'),
        session_id: sessionId,
        type: 'stop' as const,
        source: 'websocket' as const,
        occurred_at: NOW,
        received_at: NOW,
        payload: JSON.stringify({ exemple: true }),
      })),
    )
    .execute();
}

/** Instantané des données historiques, hors colonne de masquage (la seule modifiable). */
async function historySnapshot(): Promise<string> {
  const sessions = await db.selectFrom('playback_sessions').selectAll().orderBy('id').execute();
  const events = await db.selectFrom('playback_events').selectAll().orderBy('id').execute();
  return JSON.stringify({ sessions: sessions.map(({ hidden_at: _hidden, updated_at: _updated, ...rest }) => rest), events });
}

describe('tâches planifiées : réglages', () => {
  it('modifie l’intervalle et recalcule la prochaine exécution', async () => {
    const response = await patch('/sync/jobs/catalog_recent', { intervalMinutes: 30 });
    expect(response.status).toBe(200);
    expect(response.body.job).toMatchObject({
      name: 'catalog_recent',
      schedule: 'interval',
      intervalMinutes: 30,
      intervalBounds: { min: 5, max: 1440 },
      dailyHour: null,
      nextRunAt: new Date(NOW.getTime() + 30 * MINUTE).toISOString(),
    });
  });

  it('refuse un intervalle hors bornes ou un réglage inadapté au type de tâche', async () => {
    expect((await patch('/sync/jobs/catalog_recent', { intervalMinutes: 2 })).status).toBe(400);
    expect((await patch('/sync/jobs/catalog_full', { intervalMinutes: 30 })).status).toBe(400);
    expect((await patch('/sync/jobs/catalog_recent', { dailyHour: 3 })).status).toBe(400);
    expect((await patch('/sync/jobs/stats_rebuild', { intervalMinutes: 60 })).status).toBe(400);
    expect((await patch('/sync/jobs/stats_rebuild', { dailyHour: 24 })).status).toBe(400);
    expect((await patch('/sync/jobs/inconnue', { enabled: false })).status).toBe(400);
    expect((await patch('/sync/jobs/catalog_recent', { autre: 1 })).status).toBe(400);
  });

  it('modifie l’heure de la reconstruction nocturne (heure locale du fuseau des statistiques)', async () => {
    const response = await patch('/sync/jobs/stats_rebuild', { dailyHour: 6 });
    expect(response.status).toBe(200);
    // 23/11 à 13 h à Paris : prochaine occurrence de 6 h le 24/11, soit 5 h UTC.
    expect(response.body.job).toMatchObject({ schedule: 'daily', dailyHour: 6, nextRunAt: '2026-11-24T05:00:00.000Z' });
    const status = (await get('/sync/status')).body as { jobs: { name: string; dailyHour: number | null }[] };
    expect(status.jobs.find((job) => job.name === 'stats_rebuild')?.dailyHour).toBe(6);
  });

  it('présente les tâches dans l’ordre de leur définition', async () => {
    await patch('/sync/jobs/catalog_recent', { enabled: true });
    const status = (await get('/sync/status')).body as { jobs: { name: string }[] };
    expect(status.jobs.map((job) => job.name)).toEqual(['catalog_full', 'catalog_recent', 'activity_reconcile', 'stats_rebuild', 'backup']);
  });

  it('suspend puis réactive une tâche', async () => {
    expect((await patch('/sync/jobs/activity_reconcile', { enabled: false })).body.job.enabled).toBe(false);
    expect((await db.selectFrom('sync_jobs').select('enabled').where('name', '=', 'activity_reconcile').executeTakeFirstOrThrow()).enabled).toBe(0);
    expect((await patch('/sync/jobs/activity_reconcile', { enabled: true })).body.job.enabled).toBe(true);
  });

  it('exige une session et l’en-tête anti-CSRF', async () => {
    expect((await request(app).patch('/api/v1/sync/jobs/catalog_recent').set(CSRF).send({ enabled: false })).status).toBe(401);
    expect((await request(app).patch('/api/v1/sync/jobs/catalog_recent').set('Cookie', cookie).send({ enabled: false })).status).toBe(403);
  });
});

describe('exclusions des statistiques', () => {
  it('ne liste pas une bibliothèque supprimée de Jellyfin et ne change pas son suivi', async () => {
    const OLD = id('a9');
    await db.insertInto('libraries').values({ id: OLD, name: 'Anciennes', collection_type: 'movies', is_tracked: 0, archived_at: NOW, first_seen_at: NOW, last_synced_at: NOW }).execute();
    expect((await get('/settings/exclusions')).body.libraries.map((library: { id: string }) => library.id)).not.toContain(OLD);
    // Toutes les bibliothèques listées redeviennent suivies ; la supprimée reste telle quelle.
    expect((await put('/settings/exclusions', { excludedUserIds: [], untrackedLibraryIds: [] })).status).toBe(200);
    expect((await db.selectFrom('libraries').select('is_tracked').where('id', '=', OLD).executeTakeFirstOrThrow()).is_tracked).toBe(0);
    expect((await put('/settings/exclusions', { excludedUserIds: [], untrackedLibraryIds: [OLD] })).status).toBe(400);
  });

  it('liste utilisateurs et bibliothèques, et signale les bibliothèques non prises en charge', async () => {
    const response = await get('/settings/exclusions');
    expect(response.status).toBe(200);
    expect(response.body.users).toEqual([
      { id: U1, name: 'Alice', primaryImageTag: null, isAdministrator: true, archived: false, excluded: false },
      { id: U2, name: 'Bruno', primaryImageTag: null, isAdministrator: false, archived: false, excluded: false },
    ]);
    expect(response.body.libraries.map((library: { name: string; supported: boolean }) => [library.name, library.supported])).toEqual([
      ['Documentaires', true],
      ['Films', true],
      ['Livres', false],
    ]);
  });

  it('reconstruit les statistiques sans toucher à l’historique, puis réintègre', async () => {
    const before = await historySnapshot();
    const version = (await deps.statsSettings.get()).version;
    expect(await watchCount()).toBe(3);

    const response = await put('/settings/exclusions', { excludedUserIds: [U2], untrackedLibraryIds: [L2] });
    expect(response.status).toBe(200);
    expect(response.body.rebuildRequested).toBe(true);
    expect((await deps.statsSettings.get()).version).toBe(version + 1);
    await deps.scheduler.whenIdle();
    expect(await watchCount()).toBe(1);
    expect(await historyTotal()).toBe(3);
    expect(await historySnapshot()).toBe(before);

    // Mêmes listes : rien ne change, aucune reconstruction.
    const same = await put('/settings/exclusions', { excludedUserIds: [U2], untrackedLibraryIds: [L2] });
    expect(same.body.rebuildRequested).toBe(false);
    expect((await deps.statsSettings.get()).version).toBe(version + 1);

    await put('/settings/exclusions', { excludedUserIds: [], untrackedLibraryIds: [] });
    await deps.scheduler.whenIdle();
    expect(await watchCount()).toBe(3);
    expect(await historySnapshot()).toBe(before);
  });

  it('refuse un identifiant inconnu sans rien modifier', async () => {
    const response = await put('/settings/exclusions', { excludedUserIds: [id('ee')], untrackedLibraryIds: [] });
    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual({ unknownUserIds: [id('ee')], unknownLibraryIds: [] });
    expect((await put('/settings/exclusions', { excludedUserIds: ['pas-un-id'], untrackedLibraryIds: [] })).status).toBe(400);
    expect((await put('/settings/exclusions', { excludedUserIds: [] })).status).toBe(400);
    expect((await get('/settings/exclusions')).body.users.every((user: { excluded: boolean }) => !user.excluded)).toBe(true);
  });
});

describe('masquage d’une lecture', () => {
  it('sort la lecture des statistiques et de l’historique par défaut, puis la rend visible', async () => {
    const before = await historySnapshot();
    const [first] = sessionIds as [number];

    const hidden = await patch(`/history/${first}`, { hidden: true });
    expect(hidden.status).toBe(200);
    expect(hidden.body.session).toMatchObject({ id: first, hiddenAt: NOW.toISOString(), counted: null });
    expect(await watchCount()).toBe(2);
    expect(await historyTotal()).toBe(2);
    expect(await historyTotal('?hidden=only')).toBe(1);
    expect(await historyTotal('?hidden=include')).toBe(3);
    expect((await get(`/history/${first}`)).body.session.hiddenAt).toBe(NOW.toISOString());
    expect((await get('/system/info')).body.counts).toMatchObject({ sessions: 3, hiddenSessions: 1, events: 3 });

    const visible = await patch(`/history/${first}`, { hidden: false });
    expect(visible.body.session).toMatchObject({ hiddenAt: null, counted: true });
    expect(await watchCount()).toBe(3);
    expect(await historyTotal()).toBe(3);
    expect(await historySnapshot()).toBe(before);
  });

  it('ne recalcule que le couple utilisateur × média concerné', async () => {
    const others = await db.selectFrom('stat_watches').select('id').where('item_id', '=', M2).execute();
    await patch(`/history/${sessionIds[0]}`, { hidden: true });
    expect(await db.selectFrom('stat_watches').select('id').where('item_id', '=', M2).execute()).toEqual(others);
  });

  it('survit à une reconstruction complète', async () => {
    await patch(`/history/${sessionIds[0]}`, { hidden: true });
    await deps.statsUpdater.rebuildAll();
    expect(await watchCount()).toBe(2);
  });

  it('répond 404 pour une lecture inconnue et 400 pour un corps invalide', async () => {
    expect((await patch('/history/999999', { hidden: true })).status).toBe(404);
    expect((await patch(`/history/${sessionIds[0]}`, { hidden: 'oui' })).status).toBe(400);
    expect((await patch(`/history/${sessionIds[0]}`, {})).status).toBe(400);
    expect((await get('/history?hidden=tout')).status).toBe(400);
  });
});

describe('masquage en lot', () => {
  it('masque plusieurs lectures, ignore les inconnues, puis les rend visibles', async () => {
    const before = await historySnapshot();
    const [first, second] = sessionIds as [number, number];
    const hidden = await post('/history/hide', { ids: [first, second, second, 999999], hidden: true });
    expect(hidden.status).toBe(200);
    expect(hidden.body).toEqual({ updated: 2 });
    expect(await watchCount()).toBe(1);
    expect(await historyTotal()).toBe(1);

    expect((await post('/history/hide', { ids: [first, second], hidden: false })).body).toEqual({ updated: 2 });
    expect(await watchCount()).toBe(3);
    expect(await historySnapshot()).toBe(before);
  });

  it('refuse une liste vide, trop longue ou mal formée', async () => {
    expect((await post('/history/hide', { ids: [], hidden: true })).status).toBe(400);
    expect((await post('/history/hide', { ids: Array.from({ length: 501 }, (_, i) => i + 1), hidden: true })).status).toBe(400);
    expect((await post('/history/hide', { ids: ['1'], hidden: true })).status).toBe(400);
    expect((await post('/history/hide', { ids: [1] })).status).toBe(400);
  });
});

describe('suppression définitive de lectures', () => {
  const eventCount = async () => (await db.selectFrom('playback_events').select('id').execute()).length;

  it('supprime une lecture, ses événements et son visionnage, sans toucher aux autres', async () => {
    const [first] = sessionIds as [number];
    const others = await db.selectFrom('stat_watches').select('id').where('item_id', '=', M2).execute();
    const response = await del(`/history/${first}`);
    expect(response.status).toBe(204);
    expect((await get(`/history/${first}`)).status).toBe(404);
    expect(await historyTotal('?hidden=include')).toBe(2);
    expect(await eventCount()).toBe(2);
    expect(await watchCount()).toBe(2);
    expect(await db.selectFrom('stat_watches').select('id').where('item_id', '=', M2).execute()).toEqual(others);
    expect((await del(`/history/${first}`)).status).toBe(404);
  });

  it('refuse de supprimer une lecture en cours', async () => {
    const [first] = sessionIds as [number];
    await db.updateTable('playback_sessions').set({ state: 'active', ended_at: null, end_reason: null }).where('id', '=', first).execute();
    expect((await del(`/history/${first}`)).status).toBe(409);
    expect(await historyTotal('?hidden=include')).toBe(3);
  });

  it('supprime en lot les lectures terminées et compte celles laissées', async () => {
    const [first, second, third] = sessionIds as [number, number, number];
    await db.updateTable('playback_sessions').set({ state: 'paused', ended_at: null, end_reason: null }).where('id', '=', third).execute();
    const response = await post('/history/delete', { ids: [first, second, third, 999999] });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ deleted: 2, skipped: 2 });
    expect(await historyTotal('?hidden=include')).toBe(1);
    expect(await eventCount()).toBe(1);
    // Visionnages des lectures supprimées recalculés (celui de la lecture en pause, posée en base, n'est pas concerné).
    expect(await db.selectFrom('stat_watches').select('id').where('item_id', '=', M1).execute()).toEqual([]);
  });

  it('supprime aussi une lecture masquée, et survit à une reconstruction complète', async () => {
    const [first] = sessionIds as [number];
    await patch(`/history/${first}`, { hidden: true });
    expect((await del(`/history/${first}`)).status).toBe(204);
    await deps.statsUpdater.rebuildAll();
    expect(await watchCount()).toBe(2);
    expect(await historyTotal('?hidden=include')).toBe(2);
  });

  it('valide l’identifiant et la liste', async () => {
    expect((await del('/history/abc')).status).toBe(400);
    expect((await post('/history/delete', { ids: [] })).status).toBe(400);
    expect((await post('/history/delete', { ids: [1], hidden: true })).status).toBe(400);
  });

  it('exige une session et l’en-tête anti-CSRF', async () => {
    expect((await request(app).delete(`/api/v1/history/${sessionIds[0]}`).set(CSRF)).status).toBe(401);
    expect((await request(app).delete(`/api/v1/history/${sessionIds[0]}`).set('Cookie', cookie)).status).toBe(403);
  });
});

describe('informations sur l’application', () => {
  it('donne la version de la base, sa taille et le volume des données', async () => {
    const response = await get('/system/info');
    expect(response.status).toBe(200);
    expect(response.body.database.reachable).toBe(true);
    expect(response.body.database.version).toMatch(/MariaDB/i);
    expect(response.body.database.sizeBytes).toBeGreaterThan(0);
    expect(response.body.counts).toEqual({ users: 2, libraries: 3, mediaItems: 2, sessions: 3, hiddenSessions: 0, events: 3, watches: 3 });
    expect(Date.parse(response.body.startedAt)).not.toBeNaN();
  });
});
