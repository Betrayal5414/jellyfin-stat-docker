import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { DEFAULT_STATS_SETTINGS } from '../../../src/services/stats/stats-settings.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Jeu de données de référence (entièrement fictif) et vérifications de la phase 10 :
 * - une lecture de 3 s est dans l'historique mais pas dans les statistiques (seuil de 30 s) ;
 * - un film vu à 92 % est terminé avec un seuil de 90 % ;
 * - un changement de paramètre ne modifie aucune session ni aucun événement.
 */

const id = (prefix: string) => prefix.padEnd(32, '0');
const [L_MOV, L_TV, L_OFF, U1, U2, UX, M1, M2, M3, M4, SER, SEA, E1, E2] = [
  'a1', 'a2', 'a3', 'b1', 'b2', 'bf', 'c1', 'c2', 'c3', 'c4', 'd1', 'd2', 'e1', 'e2',
].map(id) as [string, string, string, string, string, string, string, string, string, string, string, string, string, string];
const UNKNOWN = id('ff');

const MINUTE = 60_000;
const TICKS_PER_MINUTE = MINUTE * 10_000;
const NOW = new Date('2026-11-23T12:00:00.000Z');
const PASSWORD = 'secours-tres-long-123';

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const TABLES = [
  'stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'users', 'libraries',
  'app_settings', 'sync_runs', 'sync_jobs', 'auth_sessions',
];

let deps: AppDependencies;
let app: Express;
let cookie: string;

beforeAll(async () => {
  const config = loadTestConfig();
  deps = buildDependencies(config, logger, db, { now: () => NOW });
  app = createApp(deps);
});

beforeEach(async () => {
  await truncate(db, TABLES);
  await seedReferenceData();
  // Créée au démarrage du planificateur en production (non démarré ici).
  await deps.syncRepository.ensureJob('stats_rebuild', 24 * 60);
  await ensureTestAccount(db, 'secours', PASSWORD);
  // Le jeu de référence est daté au début des visionnages (heures, jours, carte de chaleur, 24 h) :
  // ces tests fixent ce réglage ; la datation à la fin (défaut) a ses propres tests.
  await db.insertInto('app_settings').values({ key: 'stats', value: JSON.stringify({ ...DEFAULT_STATS_SETTINGS, watchDate: 'start', version: 1 }) }).execute();
  const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password: PASSWORD });
  cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
});

afterAll(() => db.destroy());

const api = (path: string) => request(app).get(`/api/v1${path}`).set('Cookie', cookie);
const putSettings = (body: unknown) =>
  request(app).put('/api/v1/settings/stats').set('Cookie', cookie).set('X-Requested-With', 'jellyfin-stat').send(body as object);

async function seedReferenceData(): Promise<void> {
  const seen = { first_seen_at: NOW, last_synced_at: NOW };
  await db
    .insertInto('libraries')
    .values([
      { id: L_MOV, name: 'Films', collection_type: 'movies', ...seen },
      { id: L_TV, name: 'Séries', collection_type: 'tvshows', ...seen },
      { id: L_OFF, name: 'Non suivie', collection_type: 'movies', is_tracked: 0, ...seen },
    ])
    .execute();
  await db
    .insertInto('users')
    .values([
      { id: U1, name: 'Alice', ...seen },
      { id: U2, name: 'Bruno', ...seen },
      { id: UX, name: 'Exclu', excluded_from_stats: 1, ...seen },
    ])
    .execute();
  const media = (values: { id: string; type: 'Movie' | 'Series' | 'Season' | 'Episode'; name: string; library_id: string | null; runtime?: number; genres?: string[]; series_id?: string; season_id?: string; placeholder?: boolean; season?: number; episode?: number }) => ({
    id: values.id,
    type: values.type,
    name: values.name,
    library_id: values.library_id,
    series_id: values.series_id ?? null,
    season_id: values.season_id ?? null,
    parent_index_number: values.season ?? null,
    index_number: values.episode ?? null,
    runtime_ticks: values.runtime === undefined ? null : values.runtime * TICKS_PER_MINUTE,
    genres: values.genres === undefined ? null : JSON.stringify(values.genres),
    image_tags: values.type === 'Movie' ? JSON.stringify({ Primary: `tag-${values.name}` }) : null,
    is_placeholder: values.placeholder ? 1 : 0,
    ...seen,
  });
  await db
    .insertInto('media_items')
    .values([
      media({ id: M1, type: 'Movie', name: 'Film un', library_id: L_MOV, runtime: 120, genres: ['Drame', 'Comédie'] }),
      media({ id: M2, type: 'Movie', name: 'Film deux', library_id: L_MOV, runtime: 90, genres: ['Action'] }),
      media({ id: M3, type: 'Movie', name: 'Film non suivi', library_id: L_OFF, runtime: 100, genres: ['Action'] }),
      media({ id: M4, type: 'Movie', name: 'Film supprimé', library_id: null, placeholder: true }),
      media({ id: SER, type: 'Series', name: 'Série', library_id: L_TV, genres: ['Science-Fiction'] }),
    ])
    .execute();
  await db
    .insertInto('media_items')
    .values([media({ id: SEA, type: 'Season', name: 'Saison 1', library_id: L_TV, series_id: SER })])
    .execute();
  await db
    .insertInto('media_items')
    .values([
      media({ id: E1, type: 'Episode', name: 'Épisode 1', library_id: L_TV, runtime: 45, series_id: SER, season_id: SEA, season: 1, episode: 1 }),
      media({ id: E2, type: 'Episode', name: 'Épisode 2', library_id: L_TV, runtime: 45, series_id: SER, season_id: SEA, season: 1, episode: 2 }),
    ])
    .execute();

  let n = 0;
  const session = (values: {
    user: string;
    item: string;
    start: string;
    playMs: number;
    positionPercent?: number;
    runtime?: number;
    library?: string | null;
    series?: string;
    state?: 'ended' | 'active';
    client?: string | null;
    method?: string | null;
    estimated?: boolean;
    source?: 'websocket' | 'activity_log' | 'jellystat_import';
  }) => {
    n += 1;
    const startedAt = new Date(values.start);
    const endedAt = new Date(startedAt.getTime() + values.playMs);
    const runtime = values.runtime === undefined ? null : values.runtime * TICKS_PER_MINUTE;
    return {
      uid: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      source: values.source ?? (values.estimated ? ('jellystat_import' as const) : ('websocket' as const)),
      user_id: values.user,
      item_id: values.item,
      series_id: values.series ?? null,
      library_id: values.library ?? null,
      client: values.client ?? null,
      play_method: values.method ?? null,
      started_at: startedAt,
      ended_at: values.state === 'active' ? null : endedAt,
      last_event_at: endedAt,
      state: values.state ?? ('ended' as const),
      end_reason: values.state === 'active' ? null : values.estimated ? ('imported' as const) : ('stopped' as const),
      play_duration_ms: values.playMs,
      max_position_ticks: runtime === null || values.positionPercent === undefined ? null : Math.round((runtime * values.positionPercent) / 100),
      runtime_ticks: runtime,
      is_estimated: values.estimated ? 1 : 0,
    };
  };
  const web = { client: 'Jellyfin Web', method: 'DirectPlay' };
  await db
    .insertInto('playback_sessions')
    .values([
      // 1. Lecture de 3 s : dans l'historique, pas dans les statistiques.
      session({ user: U1, item: M1, start: '2026-11-20T19:00:00Z', playMs: 3_000, positionPercent: 0.04, runtime: 120, library: L_MOV, ...web }),
      // 2. Film vu à 92 % (samedi 21/11, 20 h à Paris).
      session({ user: U1, item: M1, start: '2026-11-21T19:00:00Z', playMs: 111 * MINUTE, positionPercent: 92, runtime: 120, library: L_MOV, ...web }),
      // 3 et 4. Film terminé en deux fois, 1 h 50 d'écart : un seul visionnage.
      session({ user: U1, item: M2, start: '2026-11-21T21:00:00Z', playMs: 40 * MINUTE, positionPercent: 44, runtime: 90, library: L_MOV, ...web }),
      session({ user: U1, item: M2, start: '2026-11-21T23:30:00Z', playMs: 50 * MINUTE, positionPercent: 100, runtime: 90, library: L_MOV, ...web }),
      // 5. Épisode commencé à 0 h 20 à Paris le lundi 23/11 (23 h 20 UTC le dimanche 22/11).
      session({ user: U2, item: E1, start: '2026-11-22T23:20:00Z', playMs: 45 * MINUTE, positionPercent: 98, runtime: 45, library: L_TV, series: SER, ...web }),
      // 6. Épisode suivant, transcodé, sur un autre client.
      session({ user: U2, item: E2, start: '2026-11-23T00:10:00Z', playMs: 30 * MINUTE, positionPercent: 66, runtime: 45, library: L_TV, series: SER, client: 'Android TV', method: 'Transcode' }),
      // 7. Utilisateur exclu des statistiques.
      session({ user: UX, item: M1, start: '2026-11-21T10:00:00Z', playMs: 100 * MINUTE, positionPercent: 90, runtime: 120, library: L_MOV, ...web }),
      // 8. Bibliothèque non suivie.
      session({ user: U1, item: M3, start: '2026-11-21T08:00:00Z', playMs: 100 * MINUTE, positionPercent: 100, runtime: 100, library: L_OFF, ...web }),
      // 9. Lecture en cours : prise en compte seulement à sa fin.
      session({ user: U2, item: M1, start: '2026-11-23T11:30:00Z', playMs: 20 * MINUTE, positionPercent: 15, runtime: 120, library: L_MOV, state: 'active', ...web }),
      // 10. Lecture rattrapée par le journal d'activité, sur un média supprimé avant la synchronisation
      // du catalogue (durée inconnue, sans bibliothèque) : comptée, sous « Bibliothèque inconnue ».
      session({ user: U1, item: M4, start: '2026-11-10T10:00:00Z', playMs: 60 * MINUTE, estimated: true, source: 'activity_log' }),
    ])
    .execute();

  const first = await db.selectFrom('playback_sessions').select('id').orderBy('id').executeTakeFirstOrThrow();
  await db
    .insertInto('playback_events')
    .values(
      (['start', 'stop'] as const).map((type, index) => ({
        event_uid: `evenement-de-reference-${index}`.padEnd(40, '0'),
        session_id: first.id,
        type,
        source: 'websocket' as const,
        occurred_at: new Date(Date.UTC(2026, 10, 20, 19, 0, index * 3)),
        received_at: new Date(Date.UTC(2026, 10, 20, 19, 0, index * 3)),
        user_id: U1,
        item_id: M1,
        payload: JSON.stringify({ exemple: true }),
      })),
    )
    .execute();
}

/** Contenu complet des sessions et des événements, pour vérifier qu'ils ne changent jamais. */
async function snapshotHistory(): Promise<string> {
  const sessions = await db.selectFrom('playback_sessions').selectAll().orderBy('id').execute();
  const events = await db.selectFrom('playback_events').selectAll().orderBy('id').execute();
  return JSON.stringify({ sessions, events });
}

describe('calcul des statistiques', () => {
  it('prend en compte les sessions terminées, sans les lectures exclues, non suivies ou en cours', async () => {
    expect((await api('/settings/stats')).body.state).toMatchObject({ watchCount: 0, pendingSessionCount: 7 });
    expect(await deps.statsUpdater.refreshPending()).toEqual({ pairs: 5, watches: 6 });
    expect(await deps.statsUpdater.refreshPending()).toEqual({ pairs: 0, watches: 0 });

    const settings = await api('/settings/stats');
    expect(settings.body).toEqual({
      settings: { minPlaySeconds: 30, completionPercent: 90, completionRemainingMinutes: 10, resumeWindowHours: 4, resumeMinPercent: 5, resumeMaxDays: 30, watchDate: 'start', timezone: 'Europe/Paris', version: 1 },
      state: { watchCount: 6, outdatedCount: 0, pendingSessionCount: 0, rebuildRunning: false, rebuildQueued: false },
    });

    // La lecture de 3 s reste dans l'historique (10 sessions), mais pas dans les statistiques.
    expect((await api('/history?limit=50')).body.items).toHaveLength(10);
    const overview = await api('/stats/overview');
    expect(overview.status).toBe(200);
    expect(overview.body).toEqual({
      period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
      totals: {
        watchCount: 5,
        totalPlayMs: (111 + 90 + 45 + 30 + 60) * MINUTE,
        completedCount: 3,
        userCount: 2,
        itemCount: 5,
        firstWatchedAt: '2026-11-10T10:00:00.000Z',
        lastWatchedAt: '2026-11-23T00:40:00.000Z',
      },
      byMediaType: [
        { mediaType: 'Episode', watchCount: 2, totalPlayMs: 75 * MINUTE },
        { mediaType: 'Movie', watchCount: 3, totalPlayMs: 261 * MINUTE },
      ],
      // La bibliothèque non suivie n'apparaît pas ; le film supprimé (sans bibliothèque) passe en dernier.
      byLibrary: [
        { libraryId: L_MOV, name: 'Films', watchCount: 2, totalPlayMs: 201 * MINUTE },
        { libraryId: L_TV, name: 'Séries', watchCount: 2, totalPlayMs: 75 * MINUTE },
        { libraryId: null, name: 'Unknown library', watchCount: 1, totalPlayMs: 60 * MINUTE },
      ],
    });
  });

  it("ne compte nulle part une lecture importée de Jellystat dont la bibliothèque est inconnue", async () => {
    await deps.statsUpdater.refreshPending();
    const before = (await api('/stats/overview')).body;
    await db
      .insertInto('playback_sessions')
      .values({
        uid: '00000000-0000-4000-8000-000000000098', source: 'jellystat_import', user_id: U2, item_id: M4, library_id: null,
        started_at: new Date('2026-11-12T10:00:00Z'), ended_at: new Date('2026-11-12T11:00:00Z'), last_event_at: new Date('2026-11-12T11:00:00Z'),
        state: 'ended', end_reason: 'imported', play_duration_ms: 60 * MINUTE, is_estimated: 1,
      })
      .execute();
    expect((await api('/settings/stats')).body.state).toMatchObject({ pendingSessionCount: 0 });
    expect(await deps.statsUpdater.refreshPending()).toEqual({ pairs: 0, watches: 0 });
    expect(await deps.statsUpdater.rebuildAll()).toMatchObject({ sessions: 7, watches: 6 });
    expect((await api('/stats/overview')).body).toEqual(before);
    // Elle reste dans l'historique.
    expect((await api('/history?limit=50')).body.items).toHaveLength(11);
  });

  it('regroupe les reprises, marque les films terminés et date les visionnages en heure locale', async () => {
    await deps.statsUpdater.refreshPending();
    const watches = await db
      .selectFrom('stat_watches')
      .select(['item_id', 'session_count', 'total_play_ms', 'max_completion', 'is_counted', 'is_completed', 'local_hour', 'local_dow'])
      .select((eb) => eb.fn<string>('DATE_FORMAT', ['local_date', eb.val('%Y-%m-%d')]).as('day'))
      .orderBy('first_started_at')
      .execute();
    expect(watches).toEqual([
      { item_id: M4, session_count: 1, total_play_ms: 60 * MINUTE, max_completion: null, is_counted: 1, is_completed: 0, local_hour: 11, local_dow: 2, day: '2026-11-10' },
      { item_id: M1, session_count: 1, total_play_ms: 3_000, max_completion: 0.0004, is_counted: 0, is_completed: 0, local_hour: 20, local_dow: 5, day: '2026-11-20' },
      { item_id: M1, session_count: 1, total_play_ms: 111 * MINUTE, max_completion: 0.92, is_counted: 1, is_completed: 1, local_hour: 20, local_dow: 6, day: '2026-11-21' },
      { item_id: M2, session_count: 2, total_play_ms: 90 * MINUTE, max_completion: 1, is_counted: 1, is_completed: 1, local_hour: 22, local_dow: 6, day: '2026-11-21' },
      { item_id: E1, session_count: 1, total_play_ms: 45 * MINUTE, max_completion: 0.98, is_counted: 1, is_completed: 1, local_hour: 0, local_dow: 1, day: '2026-11-23' },
      { item_id: E2, session_count: 1, total_play_ms: 30 * MINUTE, max_completion: 0.66, is_counted: 1, is_completed: 0, local_hour: 1, local_dow: 1, day: '2026-11-23' },
    ]);
  });

  it('import Jellystat : réunit une reprise notée depuis 0 quand l’épisode suivant démarre aussitôt après', async () => {
    let n = 90;
    const imported = (item: string, start: string, minutes: number) => {
      n += 1;
      const startedAt = new Date(start);
      const endedAt = new Date(startedAt.getTime() + minutes * MINUTE);
      return {
        uid: `00000000-0000-4000-8000-0000000000${n}`, source: 'jellystat_import' as const, user_id: U1, item_id: item, series_id: SER, library_id: L_TV,
        started_at: startedAt, ended_at: endedAt, last_event_at: endedAt, state: 'ended' as const, end_reason: 'imported' as const,
        play_duration_ms: minutes * MINUTE, start_position_ticks: 0, runtime_ticks: 45 * TICKS_PER_MINUTE, is_estimated: 1,
      };
    };
    const e1Watches = () =>
      db.selectFrom('stat_watches').select(['session_count', 'is_completed']).where('user_id', '=', U1).where('item_id', '=', E1).orderBy('first_started_at').execute();
    // Épisode 1 : 30 min un jour, puis 12 min le lendemain (départ noté 0).
    await db.insertInto('playback_sessions').values([imported(E1, '2026-11-15T20:00:00Z', 30), imported(E1, '2026-11-16T20:00:00Z', 12)]).execute();
    await deps.statsUpdater.rebuildAll();
    expect(await e1Watches()).toEqual([{ session_count: 1, is_completed: 0 }, { session_count: 1, is_completed: 0 }]);

    // L'épisode 2 démarre 3 min après : la lecture du lendemain est allée au bout, c'est une reprise.
    await db.insertInto('playback_sessions').values(imported(E2, '2026-11-16T20:15:00Z', 40)).execute();
    await deps.statsUpdater.rebuildAll();
    expect(await e1Watches()).toEqual([{ session_count: 2, is_completed: 1 }]);
  });

  it("intègre une lecture qui se termine plus tard, sans toucher aux autres visionnages", async () => {
    await deps.statsUpdater.refreshPending();
    const before = await db.selectFrom('stat_watches').select(['id', 'item_id']).where('item_id', '!=', M1).orderBy('id').execute();
    await db.updateTable('playback_sessions').set({ state: 'ended', end_reason: 'stopped', ended_at: new Date('2026-11-23T11:50:00Z') }).where('state', '=', 'active').execute();

    expect(await deps.statsUpdater.refreshPending()).toEqual({ pairs: 1, watches: 1 });
    const after = await db.selectFrom('stat_watches').select(['id', 'item_id']).where('item_id', '!=', M1).orderBy('id').execute();
    expect(after).toEqual(before);
    expect((await api('/stats/overview')).body.totals.watchCount).toBe(6);
  });

  it('un changement de paramètre reconstruit les statistiques sans modifier aucune session ni aucun événement', async () => {
    await deps.statsUpdater.refreshPending();
    const history = await snapshotHistory();

    // Durée minimale 2 s : la lecture de 3 s entre dans les statistiques.
    const lower = await putSettings({ minPlaySeconds: 2 });
    expect(lower.status).toBe(200);
    expect(lower.body).toMatchObject({ rebuildRequested: true, settings: { minPlaySeconds: 2, version: 2 } });
    await deps.scheduler.whenIdle();
    expect((await api('/stats/overview')).body.totals.watchCount).toBe(6);

    // Seuil « terminé » à 95 %, règle du générique désactivée : le film vu à 92 % n'est plus terminé.
    await putSettings({ minPlaySeconds: 30, completionPercent: 95, completionRemainingMinutes: 0 });
    await deps.scheduler.whenIdle();
    expect((await api('/stats/overview')).body.totals).toMatchObject({ watchCount: 5, completedCount: 2 });

    // Fenêtre de reprise de 1 h : le film en deux fois (1 h 50 d'écart) devient deux visionnages.
    await putSettings({ resumeWindowHours: 1 });
    await deps.scheduler.whenIdle();
    expect((await api('/stats/overview')).body.totals.watchCount).toBe(6);

    // Fuseau UTC : l'épisode commencé à 23 h 20 UTC le 22/11 change de jour.
    await putSettings({ timezone: 'UTC' });
    await deps.scheduler.whenIdle();
    const days = await api('/stats/timeseries?granularity=day&from=2026-11-22&to=2026-11-23&mediaType=Episode');
    expect(days.body.series[0].values.map((v: { watchCount: number }) => v.watchCount)).toEqual([1, 1]);

    // Même valeur renvoyée : aucune reconstruction.
    expect((await putSettings({ timezone: 'UTC' })).body).toMatchObject({ rebuildRequested: false, settings: { version: 5 } });

    expect(await snapshotHistory()).toBe(history);
    const state = (await api('/settings/stats')).body.state;
    expect(state).toMatchObject({ outdatedCount: 0, pendingSessionCount: 0 });
    const runs = await db.selectFrom('sync_runs').select(['job_name', 'status']).execute();
    expect(runs).toHaveLength(4);
    expect(runs.every((run) => run.job_name === 'stats_rebuild' && run.status === 'success')).toBe(true);
  });

  it('refuse les paramètres invalides sans rien modifier', async () => {
    for (const body of [{ timezone: 'Europe/Lyon' }, { timezone: '+02:00' }, { completionPercent: 0 }, { minPlaySeconds: -5 }, { inconnu: 1 }, { resumeWindowHours: 'quatre' }, { resumeMinPercent: 0 }, { resumeMaxDays: 400 }]) {
      const response = await putSettings(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await api('/settings/stats')).body.settings.version).toBe(1);
    expect((await request(app).put('/api/v1/settings/stats').set('Cookie', cookie).send({ minPlaySeconds: 10 })).status).toBe(403);
  });

  it('programme la reconstruction complète chaque nuit à 4 h (heure locale)', async () => {
    const result = await deps.scheduler.runOnce('stats_rebuild');
    expect(result.status).toBe('success');
    expect(result.stats).toMatchObject({ settingsVersion: 1, sessions: 7, watches: 6, counted: 5, completed: 3 });
    const job = await db.selectFrom('sync_jobs').select('next_run_at').where('name', '=', 'stats_rebuild').executeTakeFirstOrThrow();
    expect(job.next_run_at?.toISOString()).toBe('2026-11-24T03:00:00.000Z');
  });
});

describe('API des statistiques', () => {
  beforeEach(async () => {
    await deps.statsUpdater.refreshPending();
  });

  it('exige une session', async () => {
    for (const path of ['/stats/overview', '/stats/top-media', '/settings/stats', `/users/${U1}/stats`]) {
      expect((await request(app).get(`/api/v1${path}`)).status).toBe(401);
    }
  });

  it('filtre par période (dates locales incluses), utilisateur, bibliothèque et type', async () => {
    expect((await api('/stats/overview?from=2026-11-21&to=2026-11-21')).body.totals).toMatchObject({ watchCount: 2, completedCount: 2 });
    expect((await api('/stats/overview?from=2026-11-23&to=2026-11-23')).body.totals.watchCount).toBe(2);
    expect((await api(`/stats/overview?userId=${U2}`)).body.totals.watchCount).toBe(2);
    expect((await api(`/stats/overview?libraryId=${L_MOV}`)).body.totals.watchCount).toBe(2);
    expect((await api('/stats/overview?mediaType=Episode')).body.totals.totalPlayMs).toBe(75 * MINUTE);
    for (const query of ['from=2026-11-24&to=2026-11-23', 'from=2026-02-30', 'userId=alice', 'mediaType=Audio']) {
      expect((await api(`/stats/overview?${query}`)).status).toBe(400);
    }
  });

  it('répartit par bibliothèque, en suivant les filtres', async () => {
    expect((await api(`/stats/overview?libraryId=${L_TV}`)).body.byLibrary).toEqual([{ libraryId: L_TV, name: 'Séries', watchCount: 2, totalPlayMs: 75 * MINUTE }]);
    expect((await api(`/stats/overview?userId=${U1}`)).body.byLibrary).toEqual([
      { libraryId: L_MOV, name: 'Films', watchCount: 2, totalPlayMs: 201 * MINUTE },
      { libraryId: null, name: 'Unknown library', watchCount: 1, totalPlayMs: 60 * MINUTE },
    ]);
    expect((await api('/stats/overview?from=2026-11-01&to=2026-11-02')).body.byLibrary).toEqual([]);
  });

  describe('bibliothèques (phase 17)', () => {
    it('liste les bibliothèques par nom, avec leurs chiffres, leur contenu et le titre de leur dernier visionnage', async () => {
      await db.insertInto('media_files').values({ item_id: E1, path: '/x/e1.mkv', size_bytes: 700, last_synced_at: NOW }).execute();
      const response = await api('/libraries');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
        items: [
          {
            id: L_MOV, name: 'Films', collectionType: 'movies', primaryImageTag: null, isTracked: true, archived: false,
            watchCount: 2, totalPlayMs: 201 * MINUTE, userCount: 1, lastWatchedAt: '2026-11-22T00:20:00.000Z', lastWatchedTitle: 'Film deux',
            itemCounts: { Movie: 2 }, sizeBytes: 0, contentRuntimeMs: 210 * MINUTE,
          },
          {
            id: L_OFF, name: 'Non suivie', collectionType: 'movies', primaryImageTag: null, isTracked: false, archived: false,
            watchCount: 0, totalPlayMs: 0, userCount: 0, lastWatchedAt: null, lastWatchedTitle: null, itemCounts: { Movie: 1 }, sizeBytes: 0, contentRuntimeMs: 100 * MINUTE,
          },
          {
            id: L_TV, name: 'Séries', collectionType: 'tvshows', primaryImageTag: null, isTracked: true, archived: false,
            watchCount: 2, totalPlayMs: 75 * MINUTE, userCount: 1, lastWatchedAt: '2026-11-23T00:40:00.000Z', lastWatchedTitle: 'Série',
            itemCounts: { Episode: 2, Season: 1, Series: 1 }, sizeBytes: 700, contentRuntimeMs: 90 * MINUTE,
          },
        ],
      });
      expect((await api(`/libraries/${L_TV}/stats`)).body.sizeBytes).toBe(700);
      expect((await api('/libraries?from=2026-11-23&to=2026-11-23')).body.items.map((l: { watchCount: number }) => l.watchCount)).toEqual([0, 0, 2]);
      expect((await api('/libraries?from=2026-11-24&to=2026-11-23')).status).toBe(400);
      expect((await request(app).get('/api/v1/libraries')).status).toBe(401);
    });

    it('a des totaux cohérents avec ceux du tableau de bord', async () => {
      type Library = { id: string; watchCount: number; totalPlayMs: number };
      for (const scope of ['', 'from=2026-11-21&to=2026-11-21', 'since=2026-11-22T00:00:00Z', 'from=2026-11-01&to=2026-11-02']) {
        const [list, overview] = await Promise.all([api(`/libraries?${scope}`), api(`/stats/overview?${scope}`)]);
        const unknown = (overview.body.byLibrary as { libraryId: string | null; watchCount: number; totalPlayMs: number }[]).find((entry) => entry.libraryId === null);
        const items = list.body.items as Library[];
        const sum = (key: 'watchCount' | 'totalPlayMs') => items.reduce((total, item) => total + item[key], 0) + (unknown?.[key] ?? 0);
        expect({ scope, watchCount: sum('watchCount'), totalPlayMs: sum('totalPlayMs') }).toEqual({ scope, watchCount: overview.body.totals.watchCount, totalPlayMs: overview.body.totals.totalPlayMs });
        for (const library of items) {
          const filtered = (await api(`/stats/overview?libraryId=${library.id}&${scope}`)).body.totals;
          expect([library.id, library.watchCount, library.totalPlayMs]).toEqual([library.id, filtered.watchCount, filtered.totalPlayMs]);
        }
      }
    });
  });

  describe('films et séries (phase 16)', () => {
    type Entry = { media: { id: string; name: string; isPlaceholder: boolean }; watchCount: number; totalPlayMs: number; userCount: number; lastWatchedAt: string | null };
    const ids = (body: { items: Entry[] }) => body.items.map((entry) => entry.media.id);

    it('liste le catalogue des films, avec leurs chiffres, sans les médias supprimés par défaut', async () => {
      const movies = await api('/items?type=Movie');
      expect(movies.status).toBe(200);
      expect(movies.body.total).toBe(3);
      expect(ids(movies.body)).toEqual([M2, M3, M1]);
      expect(movies.body.items[2]).toMatchObject({ media: { name: 'Film un', primaryImageTag: 'tag-Film un' }, watchCount: 1, totalPlayMs: 111 * MINUTE, userCount: 1, lastWatchedAt: '2026-11-21T20:51:00.000Z' });

      const all = (await api('/items?type=Movie&includeDeleted=true')).body;
      expect(all.total).toBe(4);
      expect(all.items.find((entry: Entry) => entry.media.id === M4)).toMatchObject({ media: { isPlaceholder: true }, watchCount: 1 });

      expect(ids((await api('/items?type=Movie&sort=duration')).body)).toEqual([M1, M2, M3]);
      // Ex aequo en visionnages : départagés par le temps, comme /stats/top-media.
      expect(ids((await api('/items?type=Movie&sort=plays')).body)).toEqual([M1, M2, M3]);
      expect(ids((await api('/items?type=Movie&sort=title&order=desc')).body)).toEqual([M1, M3, M2]);
      expect(ids((await api('/items?type=Movie&q=deux')).body)).toEqual([M2]);
      expect((await api('/items?type=Movie&q=%25')).body.total).toBe(0);
      expect(ids((await api(`/items?type=Movie&libraryId=${L_OFF}`)).body)).toEqual([M3]);
      const page = (await api('/items?type=Movie&limit=1&offset=1')).body;
      expect([page.total, ids(page)]).toEqual([3, [M3]]);
      for (const query of ['', 'type=Episode', 'type=Movie&sort=nom', 'type=Movie&limit=0', 'type=Movie&from=2026-11-24&to=2026-11-23']) {
        expect((await api(`/items?${query}`)).status).toBe(400);
      }
    });

    it('compte une série par ses épisodes et suit la période', async () => {
      const series = (await api('/items?type=Series')).body;
      expect(series.items).toEqual([expect.objectContaining({ media: expect.objectContaining({ id: SER, type: 'Series' }), watchCount: 2, totalPlayMs: 75 * MINUTE, userCount: 1 })]);
      expect((await api('/items?type=Series&from=2026-11-21&to=2026-11-21')).body.items[0].watchCount).toBe(0);
      expect((await api('/items?type=Movie&from=2026-11-23&to=2026-11-23&sort=plays')).body.items.every((entry: Entry) => entry.watchCount === 0)).toBe(true);
    });

    it('trie par ajout récent ; une série prend la date de son dernier épisode', async () => {
      const day = (value: string) => new Date(`${value}T12:00:00Z`);
      await db.updateTable('media_items').set({ date_created: day('2026-01-01') }).where('id', 'in', [SER, M1]).execute();
      await db.updateTable('media_items').set({ date_created: day('2026-11-22') }).where('id', '=', E2).execute();
      await db.updateTable('media_items').set({ date_created: day('2026-11-10') }).where('id', 'in', [M2, M3]).execute();
      const seen = { first_seen_at: NOW, last_synced_at: NOW };
      const SER2 = id('d9');
      await db.insertInto('media_items').values({ id: SER2, type: 'Series', name: 'Série récente', library_id: L_TV, date_created: day('2026-11-20'), ...seen }).execute();

      const series = (await api('/items?type=Series&sort=added')).body;
      expect(ids(series)).toEqual([SER, SER2]);
      expect(series.items[0].dateCreated).toBe('2026-11-22T12:00:00.000Z');
      // Film : sa propre date ; ex aequo par titre.
      expect(ids((await api('/items?type=Movie&sort=added')).body)).toEqual([M2, M3, M1]);
    });

    it('donne la fiche d’un film, avec son fichier sans le chemin complet', async () => {
      await db.insertInto('media_files').values({
        item_id: M1, path: '/home/compte-secret/Films/Film un (2023).mkv', size_bytes: 2_000_000_000, bitrate: 3_000_000, container: 'mkv',
        media_streams: JSON.stringify([{ Type: 'Video', Codec: 'hevc', DisplayTitle: '1080p HEVC', Width: 1920, Height: 1080, IsDefault: true }, { Type: 'Audio', Codec: 'aac', Language: 'fra', DisplayTitle: 'Français' }]),
        last_synced_at: NOW,
      }).execute();
      const response = await api(`/items/${M1}`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        media: { id: M1, name: 'Film un', type: 'Movie' },
        genres: ['Drame', 'Comédie'],
        library: { id: L_MOV, name: 'Films' },
        series: null,
        backdropImageTag: null,
        content: null,
        file: { fileName: 'Film un (2023).mkv', sizeBytes: 2_000_000_000, bitrate: 3_000_000, container: 'mkv', width: 1920, height: 1080 },
      });
      expect(response.body.file.streams.map((stream: { type: string; title: string }) => `${stream.type}:${stream.title}`)).toEqual(['Video:1080p HEVC', 'Audio:Français']);
      expect(JSON.stringify(response.body)).not.toContain('compte-secret');

      expect((await api(`/items/${SER}`)).body).toMatchObject({ media: { type: 'Series' }, file: null, content: { seasonCount: 1, episodeCount: 2, sizeBytes: 0 } });
      expect((await api(`/items/${E1}`)).body.series).toEqual({ id: SER, name: 'Série' });
      expect((await api(`/items/${M4}`)).body).toMatchObject({ media: { isPlaceholder: true }, library: null, file: null });
      expect((await api(`/items/${UNKNOWN}`)).status).toBe(404);
      expect((await api('/items/film')).status).toBe(400);
    });

    it('donne les saisons, les épisodes et la progression de chaque utilisateur d’une série', async () => {
      const response = await api(`/items/${SER}/episodes`);
      expect(response.status).toBe(200);
      expect(response.body.episodeCount).toBe(2);
      expect(response.body.seasons).toEqual([
        {
          id: SEA, name: 'Saison 1', indexNumber: 1,
          episodes: [
            expect.objectContaining({ id: E1, indexNumber: 1, parentIndexNumber: 1, watchCount: 1, totalPlayMs: 45 * MINUTE, userCount: 1, archived: false }),
            expect.objectContaining({ id: E2, indexNumber: 2, watchCount: 1, totalPlayMs: 30 * MINUTE }),
          ],
        },
      ]);
      expect(response.body.progress).toEqual([
        {
          user: { id: U2, name: 'Bruno', primaryImageTag: null, archived: false },
          watchedEpisodes: 2, completedEpisodes: 1, totalPlayMs: 75 * MINUTE,
          lastEpisode: { id: E2, name: 'Épisode 2', indexNumber: 2, parentIndexNumber: 1 },
          lastWatchedAt: '2026-11-23T00:40:00.000Z',
        },
      ]);
      expect((await api(`/items/${M1}/episodes`)).status).toBe(404);
    });

    it('filtre toutes les statistiques par film, épisode, saison ou série', async () => {
      expect((await api(`/stats/overview?itemId=${SER}`)).body.totals).toMatchObject({ watchCount: 2, itemCount: 2 });
      expect((await api(`/stats/overview?itemId=${SEA}`)).body.totals.watchCount).toBe(2);
      expect((await api(`/stats/overview?itemId=${E2}`)).body.totals.totalPlayMs).toBe(30 * MINUTE);
      expect((await api(`/stats/overview?itemId=${M1}`)).body.totals.watchCount).toBe(1);
      expect((await api(`/stats/overview?itemId=${UNKNOWN}`)).body.totals.watchCount).toBe(0);
      expect((await api(`/stats/top-users?itemId=${SER}`)).body.items.map((entry: { user: { name: string } }) => entry.user.name)).toEqual(['Bruno']);
      expect((await api(`/stats/heatmap?itemId=${M1}`)).body.cells.filter((cell: { watchCount: number }) => cell.watchCount > 0)).toEqual([{ dow: 6, hour: 20, watchCount: 1, totalPlayMs: 111 * MINUTE }]);
      expect((await api('/stats/overview?itemId=film')).status).toBe(400);
    });
  });

  describe('médias non regardés (phase 30)', () => {
    type Entry = { media: { id: string }; sizeBytes: number | null; seasonCount: number | null; lastWatchedAt: string | null; dateCreated: string | null; libraryName: string };
    const [F_NEW, F_OLD, S_NEW, S_EMPTY, EP1, EP2] = ['c7', 'c8', 'd7', 'd8', 'e7', 'e8'].map(id) as [string, string, string, string, string, string];
    const day = (value: string) => new Date(`${value}T12:00:00Z`);
    const ids = (body: { items: Entry[] }) => body.items.map((entry) => entry.media.id);
    const get = async (query = '') => (await api(`/items/unwatched?${query}`)).body;

    beforeEach(async () => {
      const seen = { first_seen_at: NOW, last_synced_at: NOW };
      await db.updateTable('media_items').set({ date_created: day('2024-01-01') }).execute();
      await db.insertInto('media_items').values([
        { id: F_NEW, type: 'Movie', name: 'Film récent', library_id: L_MOV, date_created: day('2026-11-01'), ...seen },
        { id: F_OLD, type: 'Movie', name: 'Film ancien', library_id: L_MOV, date_created: day('2024-02-01'), ...seen },
        { id: S_NEW, type: 'Series', name: 'Autre série', library_id: L_TV, date_created: day('2024-02-01'), ...seen },
        { id: S_EMPTY, type: 'Series', name: 'Série vide', library_id: L_TV, date_created: day('2024-02-01'), ...seen },
      ]).execute();
      await db.insertInto('media_items').values([
        { id: EP1, type: 'Episode', name: 'A', library_id: L_TV, series_id: S_NEW, date_created: day('2024-02-01'), ...seen },
        { id: EP2, type: 'Episode', name: 'B', library_id: L_TV, series_id: S_NEW, date_created: day('2024-03-01'), ...seen },
      ]).execute();
      const file = (item: string, size: number) => ({ item_id: item, size_bytes: size, last_synced_at: NOW });
      await db.insertInto('media_files').values([file(M1, 1000), file(F_NEW, 300), file(F_OLD, 200), file(EP1, 250), file(EP2, 250), file(E1, 400)]).execute();
      await deps.statsUpdater.rebuildAll();
    });

    it('liste les films et séries jamais regardés, les plus gros d’abord, avec les chiffres de la liste', async () => {
      const body = await get();
      // Ni bibliothèque non suivie, ni fiche minimale, ni série sans épisode, ni série dont un épisode a été vu.
      expect(ids(body)).toEqual([S_NEW, F_NEW, F_OLD]);
      expect(body.total).toBe(3);
      expect(body.summary).toEqual({ movieCount: 2, seriesCount: 1, sizeBytes: 1000, largestSizeBytes: 500, scopeSizeBytes: 2400 });
      expect(body.items[0]).toMatchObject({ libraryName: 'Séries', sizeBytes: 500, dateCreated: '2024-03-01T12:00:00.000Z', lastWatchedAt: null });
      expect([body.items[0].seasonCount, body.items[1].seasonCount]).toEqual([0, null]);
    });

    it('filtre par type, bibliothèque et ancienneté de l’ajout, trie et pagine', async () => {
      expect(ids(await get('type=Movie'))).toEqual([F_NEW, F_OLD]);
      expect((await get('type=Movie')).summary).toMatchObject({ seriesCount: 0, scopeSizeBytes: 1500 });
      expect(ids(await get(`libraryId=${L_TV}`))).toEqual([S_NEW]);
      expect(ids(await get('addedMonths=3'))).toEqual([S_NEW, F_OLD]);
      expect(ids(await get('sort=title'))).toEqual([S_NEW, F_OLD, F_NEW]);
      expect(ids(await get('sort=added&order=desc'))).toEqual([F_NEW, S_NEW, F_OLD]);
      const page = await get('limit=1&offset=1');
      expect([page.total, ids(page), page.summary.sizeBytes]).toEqual([3, [F_NEW], 1000]);
      for (const query of ['type=Episode', 'sort=plays', 'unwatchedMonths=-1', 'addedMonths=x', 'limit=101', 'libraryId=films']) {
        expect((await api(`/items/unwatched?${query}`)).status).toBe(400);
      }
    });

    it('« plus vu depuis » : seulement les médias déjà vus, d’après leur dernier visionnage', async () => {
      expect(ids(await get('unwatchedMonths=6'))).toEqual([]);
      // Un an plus tôt : M2 seulement vu il y a longtemps, les jamais regardés n'y sont pas.
      await db.updateTable('playback_sessions').set({ started_at: day('2025-10-01'), ended_at: day('2025-10-02'), last_event_at: day('2025-10-02') }).where('item_id', '=', M2).execute();
      await deps.statsUpdater.rebuildAll();
      const body = await get('unwatchedMonths=12');
      expect(ids(body)).toEqual([M2]);
      expect(body.items[0].lastWatchedAt).toBe('2025-10-02T12:00:00.000Z');
      expect(ids(await get('unwatchedMonths=24'))).toEqual([]);
    });

    it('tient compte des utilisateurs exclus et des lectures en cours, pas des lectures trop courtes ni masquées', async () => {
      const play = (item: string, uid: number, user: string, minutes: number, extra: object = {}) =>
        db.insertInto('playback_sessions').values({
          uid: `00000000-0000-4000-8000-0000000007${uid}`, source: 'websocket', user_id: user, item_id: item, started_at: day('2026-11-20'), ended_at: day('2026-11-20'),
          last_event_at: day('2026-11-20'), state: 'ended', end_reason: 'stopped', play_duration_ms: minutes * MINUTE, ...extra,
        }).execute();
      await play(F_NEW, 10, UX, 0.1);
      await play(F_OLD, 11, UX, 30, { hidden_at: NOW });
      expect(ids(await get())).toEqual([S_NEW, F_NEW, F_OLD]);
      await play(F_NEW, 12, UX, 30);
      await play(EP1, 13, U1, 5, { state: 'active', ended_at: null, end_reason: null });
      expect(ids(await get())).toEqual([F_OLD]);
    });
  });

  describe('liste des utilisateurs (phase 15)', () => {
    type Entry = { user: { id: string; name: string; archived: boolean; excludedFromStats: boolean }; watchCount: number; totalPlayMs: number; completedCount: number; rank: { duration: number | null; plays: number | null } };

    beforeEach(async () => {
      const seen = { first_seen_at: NOW, last_synced_at: NOW };
      await db.insertInto('users').values({ id: id('b9'), name: 'Ancien compte', archived_at: NOW, ...seen }).execute();
    });

    it('liste tous les utilisateurs, avec leurs chiffres, leur rang et des zéros sans visionnage', async () => {
      const response = await api('/users');
      expect(response.status).toBe(200);
      expect(response.body.period).toEqual({ from: null, to: null, since: null, timezone: 'Europe/Paris' });
      expect(response.body.activeUserCount).toBe(2);
      expect(response.body.items).toEqual([
        {
          user: { id: U1, name: 'Alice', primaryImageTag: null, isAdministrator: false, excludedFromStats: false, archived: false },
          watchCount: 3, totalPlayMs: 261 * MINUTE, completedCount: 2, itemCount: 3, lastWatchedAt: '2026-11-22T00:20:00.000Z',
          rank: { duration: 1, plays: 1 },
        },
        {
          user: { id: U2, name: 'Bruno', primaryImageTag: null, isAdministrator: false, excludedFromStats: false, archived: false },
          watchCount: 2, totalPlayMs: 75 * MINUTE, completedCount: 1, itemCount: 2, lastWatchedAt: '2026-11-23T00:40:00.000Z',
          rank: { duration: 2, plays: 2 },
        },
        // Sans visionnage : par nom, sans rang ; l'archivé et l'exclu restent visibles.
        {
          user: { id: id('b9'), name: 'Ancien compte', primaryImageTag: null, isAdministrator: false, excludedFromStats: false, archived: true },
          watchCount: 0, totalPlayMs: 0, completedCount: 0, itemCount: 0, lastWatchedAt: null, rank: { duration: null, plays: null },
        },
        {
          user: { id: UX, name: 'Exclu', primaryImageTag: null, isAdministrator: false, excludedFromStats: true, archived: false },
          watchCount: 0, totalPlayMs: 0, completedCount: 0, itemCount: 0, lastWatchedAt: null, rank: { duration: null, plays: null },
        },
      ]);
    });

    it('suit la période et les filtres', async () => {
      const day = (await api('/users?from=2026-11-23&to=2026-11-23')).body;
      expect(day.activeUserCount).toBe(1);
      expect(day.items.map((entry: Entry) => [entry.user.name, entry.watchCount, entry.rank.duration])).toEqual([
        ['Bruno', 2, 1],
        ['Alice', 0, null],
        ['Ancien compte', 0, null],
        ['Exclu', 0, null],
      ]);
      // Un `userId` fourni est ignoré : la liste reste complète.
      expect((await api(`/users?userId=${U2}`)).body.items).toHaveLength(4);
      for (const query of ['from=2026-11-24&to=2026-11-23', 'libraryId=films', 'mediaType=Audio']) {
        expect((await api(`/users?${query}`)).status).toBe(400);
      }
      expect((await request(app).get('/api/v1/users')).status).toBe(401);
    });

    it('a des totaux identiques à ceux du tableau de bord, quels que soient les filtres', async () => {
      const scopes = ['', 'from=2026-11-21&to=2026-11-21', `libraryId=${L_MOV}`, `libraryId=${L_TV}`, 'mediaType=Episode', 'since=2026-11-22T00:00:00Z', 'from=2026-11-01&to=2026-11-02'];
      for (const scope of scopes) {
        const [list, overview] = await Promise.all([api(`/users?${scope}`), api(`/stats/overview?${scope}`)]);
        const items = list.body.items as Entry[];
        const sum = (key: 'watchCount' | 'totalPlayMs' | 'completedCount') => items.reduce((total, entry) => total + entry[key], 0);
        expect({ scope, watchCount: sum('watchCount'), totalPlayMs: sum('totalPlayMs'), completedCount: sum('completedCount'), users: list.body.activeUserCount }).toEqual({
          scope,
          watchCount: overview.body.totals.watchCount,
          totalPlayMs: overview.body.totals.totalPlayMs,
          completedCount: overview.body.totals.completedCount,
          users: overview.body.totals.userCount,
        });
      }
    });
  });

  it("filtre l'historique par bibliothèque (celle de la session, sinon celle du média)", async () => {
    // Une session importée sans bibliothèque, sur un média de la bibliothèque des séries.
    await db.insertInto('playback_sessions').values({
      uid: '00000000-0000-4000-8000-000000000099', source: 'jellystat_import', user_id: U2, item_id: E1, series_id: SER, library_id: null,
      started_at: new Date('2026-11-01T10:00:00Z'), ended_at: new Date('2026-11-01T10:40:00Z'), last_event_at: new Date('2026-11-01T10:40:00Z'),
      state: 'ended', end_reason: 'imported', play_duration_ms: 40 * MINUTE, is_estimated: 1,
    }).execute();
    const series = (await api(`/history?libraryId=${L_TV}`)).body.items as { item: { id: string } }[];
    expect(series.map((session) => session.item.id)).toEqual([E2, E1, E1]);
    expect((await api(`/history?libraryId=${L_MOV}`)).body.items).toHaveLength(6);
    expect((await api('/history?libraryId=films')).status).toBe(400);
  });

  describe('historique : recherche, filtres, tri et lectures courtes (phase 14)', () => {
    // Sessions du jeu de référence, par ordre d'insertion (1 = lecture de 3 s… 10 = import).
    let ids: number[];
    beforeEach(async () => {
      ids = (await db.selectFrom('playback_sessions').select('id').orderBy('id').execute()).map((row) => row.id);
    });
    const numbers = (items: { id: number }[]) => items.map((item) => ids.indexOf(item.id) + 1);
    const history = async (query: string) => {
      const response = await api(`/history?${query}`);
      expect(response.status).toBe(200);
      return response.body as { items: { id: number; counted: boolean | null }[]; total: number };
    };

    it('liste toutes les sessions, de la plus récente à la plus ancienne, avec le total et leur état statistique', async () => {
      const all = await history('');
      expect(all.total).toBe(10);
      expect(numbers(all.items)).toEqual([9, 6, 5, 4, 3, 2, 7, 8, 1, 10]);
      const counted = Object.fromEntries(all.items.map((item) => [ids.indexOf(item.id) + 1, item.counted]));
      // 1 : trop courte ; 7 : utilisateur exclu ; 8 : bibliothèque non suivie ; 9 : en cours.
      expect(counted).toEqual({ 1: false, 2: true, 3: true, 4: true, 5: true, 6: true, 7: null, 8: null, 9: null, 10: true });

      const page = await history('limit=3&offset=3');
      expect(page.total).toBe(10);
      expect(numbers(page.items)).toEqual([4, 3, 2]);
    });

    it('masque les lectures courtes sur demande, sans masquer les sessions non calculées', async () => {
      const visible = await history('includeShort=false');
      expect(visible.total).toBe(9);
      expect(numbers(visible.items)).not.toContain(1);
      expect(numbers(visible.items)).toEqual(expect.arrayContaining([7, 8, 9]));
    });

    it('cherche dans le média, la série et l’utilisateur (sans tenir compte des accents ni de la casse)', async () => {
      expect(numbers((await history('q=film%20un')).items)).toEqual([9, 2, 7, 1]);
      expect(numbers((await history('q=serie')).items)).toEqual([6, 5]);
      expect(numbers((await history('q=BRUNO')).items)).toEqual([9, 6, 5]);
      // Les caractères spéciaux de LIKE sont cherchés tels quels.
      expect((await history('q=%25')).total).toBe(0);
      expect((await history('q=_')).total).toBe(0);
    });

    it('cherche dans le média et la série seulement avec « media » (pas dans l’utilisateur)', async () => {
      expect(numbers((await history('media=serie')).items)).toEqual([6, 5]);
      expect((await history('media=BRUNO')).total).toBe(0);
      expect((await history('media=%25')).total).toBe(0);
    });

    it('filtre par utilisateur, média (ou série), type, application, méthode et état', async () => {
      expect(numbers((await history(`userId=${U2}`)).items)).toEqual([9, 6, 5]);
      expect(numbers((await history(`itemId=${M1}`)).items)).toEqual([9, 2, 7, 1]);
      expect(numbers((await history(`itemId=${SER}`)).items)).toEqual([6, 5]);
      expect(numbers((await history('mediaType=Episode')).items)).toEqual([6, 5]);
      expect(numbers((await history('client=Android%20TV')).items)).toEqual([6]);
      expect(numbers((await history('playMethod=Transcode')).items)).toEqual([6]);
      expect(numbers((await history('state=active')).items)).toEqual([9]);
      expect(numbers((await history(`userId=${U1}&mediaType=Movie&includeShort=false`)).items)).toEqual([4, 3, 2, 8, 10]);
    });

    it('filtre sur plusieurs utilisateurs (userId répété), doublons ignorés', async () => {
      // Tous sauf la session 7 (utilisateur exclu).
      expect(numbers((await history(`userId=${U1}&userId=${U2}`)).items)).toEqual([9, 6, 5, 4, 3, 2, 8, 1, 10]);
      expect((await history(`userId=${U2}&userId=${U2}`)).total).toBe(3);
      expect(numbers((await api(`/history/watches?userId=${U2}&userId=${UX}`)).body.items.flatMap((watch: { sessions: { id: number }[] }) => watch.sessions))).toEqual(
        expect.arrayContaining([9, 6, 5, 7]),
      );
      expect((await api(`/history?userId=${U1}&userId=pas-un-id`)).status).toBe(400);
    });

    it('rattache à sa série une session enregistrée sans série (rattrapage avant la synchronisation du catalogue)', async () => {
      await db.insertInto('playback_sessions').values({
        uid: '00000000-0000-4000-8000-000000000098', source: 'activity_log', user_id: U1, item_id: E2, series_id: null, library_id: L_TV,
        started_at: new Date('2026-11-02T20:00:00Z'), ended_at: new Date('2026-11-02T20:40:00Z'), last_event_at: new Date('2026-11-02T20:40:00Z'),
        state: 'ended', end_reason: 'stopped', play_duration_ms: 40 * MINUTE, is_estimated: 1,
      }).execute();
      const bySeries = (await history(`itemId=${SER}`)).items as unknown as { item: { id: string }; series: { id: string; name: string } | null; seasonId: string | null }[];
      expect(bySeries.map((session) => session.item.id)).toEqual([E2, E1, E2]);
      expect(bySeries[2]).toMatchObject({ series: { id: SER, name: 'Série' }, seasonId: SEA });
      expect((await history(`itemId=${SEA}`)).total).toBe(3);
      expect((await history('q=serie')).total).toBe(3);
    });

    it('signale le média supprimé de Jellyfin (fiche minimale) de chaque lecture', async () => {
      const items = (await history('limit=50')).items as unknown as { item: { id: string; deleted: boolean } }[];
      expect(items.filter((session) => session.item.deleted).map((session) => session.item.id)).toEqual([M4]);
      expect(items.filter((session) => !session.item.deleted).length).toBeGreaterThan(0);
    });

    it('filtre par jour local (fuseau des statistiques) et par instant', async () => {
      // La session 5 commence le 22/11 à 23 h 20 UTC, soit le 23/11 à 0 h 20 à Paris.
      expect(numbers((await history('from=2026-11-23&to=2026-11-23')).items)).toEqual([9, 6, 5]);
      expect(numbers((await history('to=2026-11-20')).items)).toEqual([1, 10]);
      expect(numbers((await history('since=2026-11-23T00:00:00Z')).items)).toEqual([9, 6]);
      // from et since ensemble : la borne la plus tardive.
      expect(numbers((await history('from=2026-11-01&since=2026-11-23T00:00:00Z')).items)).toEqual([9, 6]);
    });

    it('trie par durée, utilisateur ou média, dans les deux sens', async () => {
      expect(numbers((await history('sort=playDuration&order=asc&limit=2')).items)).toEqual([1, 9]);
      expect(numbers((await history('sort=playDuration&limit=1')).items)).toEqual([2]);
      expect(numbers((await history('sort=user&order=asc')).items).slice(0, 6)).toEqual([4, 3, 2, 8, 1, 10]);
      // Titre (nom de la série pour un épisode, puis saison et épisode), puis du plus récent au plus ancien.
      expect(numbers((await history('sort=item&order=asc')).items)).toEqual([4, 3, 8, 10, 9, 2, 7, 1, 5, 6]);
      expect(numbers((await history('sort=startedAt&order=asc&limit=2')).items)).toEqual([10, 1]);
    });

    it('regroupe les reprises en visionnages, avec les mêmes filtres, tris et pagination', async () => {
      const watches = async (query: string) => {
        const response = await api(`/history/watches?${query}`);
        expect(response.status).toBe(200);
        return response.body as { items: { key: string; watchId: number | null; completed: boolean | null; completion: number | null; completionEstimated: boolean; startedAt: string; playDurationMs: number; sessions: { id: number; startedAt: string }[] }[]; total: number };
      };
      const groups = (body: Awaited<ReturnType<typeof watches>>) => body.items.map((watch) => numbers(watch.sessions));

      // Le film vu en deux fois (sessions 3 et 4) ne fait qu'une ligne, à la date de sa première lecture.
      const all = await watches('');
      expect(all.total).toBe(9);
      expect(groups(all)).toEqual([[9], [6], [5], [3, 4], [2], [7], [8], [1], [10]]);
      const resumed = all.items[3]!;
      expect(resumed.key).toBe(`w${resumed.watchId}`);
      expect(resumed.startedAt).toBe(resumed.sessions[0]!.startedAt);
      expect(resumed.playDurationMs).toBe(90 * MINUTE);
      // Session en cours, rattachée à aucun visionnage : une ligne à elle seule.
      expect(all.items[0]).toMatchObject({ key: `s${ids[8]}`, watchId: null, completed: null, completion: null, completionEstimated: false });
      // Visionnage calculé : « terminé » et part vue selon les statistiques (nombre, pas texte).
      expect(typeof resumed.completed).toBe('boolean');
      expect(typeof resumed.completion).toBe('number');
      expect(typeof resumed.completionEstimated).toBe('boolean');

      expect(groups(await watches('limit=2&offset=3'))).toEqual([[3, 4], [2]]);
      expect((await watches('includeShort=false')).total).toBe(8);
      // Tri sur la durée cumulée du visionnage (3 + 4 = 90 min), pas sur celle d'une seule lecture.
      const byDuration = (await watches('sort=playDuration')).items;
      const durations = byDuration.map((watch) => watch.playDurationMs);
      expect(durations).toEqual([...durations].sort((a, b) => b - a));
      expect(byDuration.find((watch) => watch.sessions.length === 2)?.playDurationMs).toBe(90 * MINUTE);
      expect(groups(await watches(`userId=${U2}`))).toEqual([[9], [6], [5]]);
      expect((await watches('q=aucun-titre')).items).toEqual([]);
      expect((await api('/history/watches?sort=titre')).status).toBe(400);
    });

    it('date des visionnages : début de la première lecture, ou fin de la dernière selon le réglage', async () => {
      type Watch = { watchedAt: string; startedAt: string; sessions: { id: number; endedAt: string | null; lastEventAt: string }[] };
      const watches = async () => (await api('/history/watches')).body.items as Watch[];
      const descending = (items: Watch[]) => items.map((w) => w.watchedAt).every((d, i, all) => i === 0 || all[i - 1]! >= d);

      const byStart = await watches();
      expect(byStart.every((watch) => watch.watchedAt === watch.startedAt)).toBe(true);
      expect(descending(byStart)).toBe(true);

      expect((await putSettings({ watchDate: 'end' })).body.settings.watchDate).toBe('end');
      const byEnd = await watches();
      // Film vu en deux fois : daté de la fin de sa seconde lecture ; lecture en cours : son dernier événement.
      const resumed = byEnd.find((watch) => watch.sessions.length === 2)!;
      expect(resumed.watchedAt).toBe(resumed.sessions[1]!.endedAt);
      for (const watch of byEnd.filter((w) => w.sessions.length === 1)) expect(watch.watchedAt).toBe(watch.sessions[0]!.endedAt ?? watch.sessions[0]!.lastEventAt);
      expect(descending(byEnd)).toBe(true);
    });

    it('refuse les paramètres invalides', async () => {
      for (const query of ['sort=titre', 'order=up', 'offset=-1', 'limit=0', 'from=2026-11-23&to=2026-11-01', 'from=23/11/2026', 'includeShort=oui', 'mediaType=Series', 'since=hier']) {
        const response = await api(`/history?${query}`);
        expect(response.status, query).toBe(400);
        expect(response.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('donne les valeurs des filtres présentes dans l’historique', async () => {
      const response = await api('/history/filters');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        users: [
          { id: U1, name: 'Alice', primaryImageTag: null },
          { id: U2, name: 'Bruno', primaryImageTag: null },
          { id: UX, name: 'Exclu', primaryImageTag: null },
        ],
        clients: ['Android TV', 'Jellyfin Web'],
        playMethods: ['DirectPlay', 'Transcode'],
      });
      expect((await request(app).get('/api/v1/history/filters')).status).toBe(401);
    });
  });

  it('classe les médias : films et séries, séries seules, épisodes', async () => {
    const titles = (await api('/stats/top-media')).body.items;
    expect(titles.map((entry: { media: { id: string } }) => entry.media.id)).toEqual([SER, M1, M2, M4]);
    expect(titles[0]).toMatchObject({ media: { name: 'Série', type: 'Series' }, watchCount: 2, totalPlayMs: 75 * MINUTE, completedCount: 1, userCount: 1 });
    expect(titles[1].media).toMatchObject({ name: 'Film un', primaryImageTag: 'tag-Film un', isPlaceholder: false });
    expect(titles[3].media).toMatchObject({ name: 'Film supprimé', isPlaceholder: true });

    expect((await api('/stats/top-media?sort=duration&limit=2')).body.items.map((e: { media: { id: string } }) => e.media.id)).toEqual([M1, M2]);
    expect((await api('/stats/top-media?type=Series')).body.items.map((e: { media: { id: string } }) => e.media.id)).toEqual([SER]);
    expect((await api('/stats/top-media?type=Episode&sort=duration')).body.items.map((e: { media: { id: string } }) => e.media.id)).toEqual([E1, E2]);
    expect((await api('/stats/top-media?type=Movie')).body.items).toHaveLength(3);
  });

  it('classe les utilisateurs, les clients et les méthodes de lecture', async () => {
    const users = (await api('/stats/top-users')).body.items;
    expect(users).toEqual([
      expect.objectContaining({ user: { id: U1, name: 'Alice', primaryImageTag: null, archived: false }, watchCount: 3, totalPlayMs: 261 * MINUTE, itemCount: 3 }),
      expect.objectContaining({ user: expect.objectContaining({ name: 'Bruno' }), watchCount: 2, completedCount: 1 }),
    ]);
    expect((await api('/stats/top-clients')).body.items).toEqual([
      { key: 'Jellyfin Web', sessionCount: 4, totalPlayMs: (111 + 90 + 45) * MINUTE, userCount: 2 },
      { key: null, sessionCount: 1, totalPlayMs: 60 * MINUTE, userCount: 1 },
      { key: 'Android TV', sessionCount: 1, totalPlayMs: 30 * MINUTE, userCount: 1 },
    ]);
    const methods = (await api('/stats/play-methods')).body.items;
    expect(methods.map((m: { key: string | null; sessionCount: number }) => [m.key, m.sessionCount])).toEqual([
      ['DirectPlay', 4],
      [null, 1],
      ['Transcode', 1],
    ]);
  });

  it('produit des séries temporelles complètes, sans trou, par jour, semaine, mois ou année', async () => {
    const days = (await api('/stats/timeseries?granularity=day&from=2026-11-19&to=2026-11-23&groupBy=mediaType')).body;
    expect(days.periods).toEqual(['2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23']);
    expect(days.series.map((s: { key: string; label: string; values: { watchCount: number }[] }) => [s.key, s.label, s.values.map((v) => v.watchCount)])).toEqual([
      ['Movie', 'Movies', [0, 0, 2, 0, 0]],
      ['Episode', 'Shows', [0, 0, 0, 0, 2]],
    ]);

    const weeks = (await api('/stats/timeseries?granularity=week&from=2026-11-09&to=2026-11-23')).body;
    expect(weeks.periods).toEqual(['2026-W46', '2026-W47', '2026-W48']);
    expect(weeks.series).toEqual([{ key: 'all', label: 'Total', values: [{ watchCount: 1, totalPlayMs: 60 * MINUTE }, { watchCount: 2, totalPlayMs: 201 * MINUTE }, { watchCount: 2, totalPlayMs: 75 * MINUTE }] }]);

    const byLibrary = (await api('/stats/timeseries?granularity=month&from=2026-11-01&to=2026-11-30&groupBy=library')).body;
    expect(byLibrary.series.map((s: { key: string | null; label: string; values: { watchCount: number }[] }) => [s.key, s.label, s.values[0]?.watchCount])).toEqual([
      [L_MOV, 'Films', 2],
      [L_TV, 'Séries', 2],
      [null, 'Unknown library', 1],
    ]);

    const defaults = (await api('/stats/timeseries')).body;
    expect(defaults.period).toEqual({ from: '2026-10-25', to: '2026-11-23', since: null, timezone: 'Europe/Paris' });
    expect(defaults.periods).toHaveLength(30);
    expect((await api('/stats/timeseries?granularity=year')).body.periods).toEqual(['2022', '2023', '2024', '2025', '2026']);

    const tooLong = await api('/stats/timeseries?granularity=day&from=2020-01-01&to=2026-11-23');
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toMatchObject({ key: 'stats.tooManyPeriods', params: { max: 1000 } });
  });

  it('compte les dernières 24 heures glissantes (filtre since) et découpe par heure locale', async () => {
    const overview = (await api('/stats/overview?since=2026-11-22T12:00:00Z')).body;
    expect(overview.period).toEqual({ from: null, to: null, since: '2026-11-22T12:00:00Z', timezone: 'Europe/Paris' });
    expect(overview.totals).toMatchObject({ watchCount: 2, totalPlayMs: 75 * MINUTE });
    expect((await api('/stats/top-media?since=2026-11-22T12:00:00Z')).body.items.map((e: { media: { id: string } }) => e.media.id)).toEqual([SER]);

    // Granularité « heure » sans paramètre : les 24 dernières heures, une valeur par heure locale.
    const hours = (await api('/stats/timeseries?granularity=hour')).body;
    expect(hours.period).toEqual({ from: null, to: null, since: '2026-11-22T12:00:00.000Z', timezone: 'Europe/Paris' });
    expect(hours.periods).toHaveLength(25);
    expect(hours.periods[0]).toBe('2026-11-22T13');
    expect(hours.periods.at(-1)).toBe('2026-11-23T13');
    const counts = hours.series[0].values.map((v: { watchCount: number }) => v.watchCount);
    expect(counts[hours.periods.indexOf('2026-11-23T00')]).toBe(1);
    expect(counts[hours.periods.indexOf('2026-11-23T01')]).toBe(1);
    expect(counts.reduce((a: number, b: number) => a + b, 0)).toBe(2);

    // Par jour avec since : la première date est celle de l'instant ; un visionnage commencé avant est exclu.
    const days = (await api('/stats/timeseries?granularity=day&since=2026-11-21T19:30:00Z')).body;
    expect(days.periods).toEqual(['2026-11-21', '2026-11-22', '2026-11-23']);
    expect(days.series[0].values.map((v: { watchCount: number }) => v.watchCount)).toEqual([1, 0, 2]);

    for (const query of ['since=hier', 'since=2026-11-22', 'granularity=hour&since=2026-11-24T00:00:00Z&to=2026-11-23']) {
      expect((await api(`/stats/${query.startsWith('granularity') ? 'timeseries' : 'overview'}?${query}`)).status).toBe(400);
    }
  });

  it('donne une carte de chaleur complète jour × heure', async () => {
    const cells = (await api('/stats/heatmap')).body.cells as { dow: number; hour: number; watchCount: number }[];
    expect(cells).toHaveLength(168);
    const busy = cells.filter((cell) => cell.watchCount > 0).map((cell) => [cell.dow, cell.hour, cell.watchCount]);
    expect(busy).toEqual([
      [1, 0, 1],
      [1, 1, 1],
      [2, 11, 1],
      [6, 20, 1],
      [6, 22, 1],
    ]);
  });

  it('compare deux périodes de façon cohérente avec leurs totaux', async () => {
    const auto = (await api('/stats/compare?from=2026-11-21&to=2026-11-23')).body;
    expect(auto.previous.period).toEqual({ from: '2026-11-18', to: '2026-11-20', since: null, timezone: 'Europe/Paris' });
    expect(auto.current.totals.watchCount).toBe(4);
    expect(auto.previous.totals.watchCount).toBe(0);
    expect(auto.change.watchCount).toBeNull();

    const explicit = (await api('/stats/compare?from=2026-11-21&to=2026-11-23&previousFrom=2026-11-01&previousTo=2026-11-20')).body;
    expect(explicit.previous.totals.watchCount).toBe(1);
    expect(explicit.change).toMatchObject({ watchCount: 300, userCount: 100 });
    // La somme des deux périodes contiguës égale le total de la période qui les réunit.
    const whole = (await api('/stats/overview?from=2026-11-01&to=2026-11-23')).body.totals;
    expect(explicit.current.totals.watchCount + explicit.previous.totals.watchCount).toBe(whole.watchCount);
    expect(explicit.current.totals.totalPlayMs + explicit.previous.totals.totalPlayMs).toBe(whole.totalPlayMs);

    expect((await api('/stats/compare?from=2026-11-21')).status).toBe(400);
    expect((await api('/stats/compare?from=2026-11-21&to=2026-11-23&previousFrom=2026-11-01')).status).toBe(400);
  });

  it('rapports (phase 18) : comparaison cohérente avec la somme des périodes, quels que soient filtres et regroupements', async () => {
    type Serie = { key: string | null; values: { watchCount: number; totalPlayMs: number }[] };
    const sumSeries = (series: Serie[], key: 'watchCount' | 'totalPlayMs') => series.reduce((total, serie) => total + serie.values.reduce((sum, value) => sum + value[key], 0), 0);
    const filters = ['', `userId=${U1}`, `libraryId=${L_MOV}`, 'mediaType=Episode', `itemId=${SER}`];
    for (const filter of filters) {
      const compare = (await api(`/stats/compare?from=2026-11-21&to=2026-11-23&previousFrom=2026-11-01&previousTo=2026-11-20&${filter}`)).body;
      for (const [side, from, to] of [['current', '2026-11-21', '2026-11-23'], ['previous', '2026-11-01', '2026-11-20']] as const) {
        const totals = compare[side].totals;
        for (const [granularity, groupBy] of [['day', 'none'], ['week', 'user'], ['month', 'library'], ['day', 'mediaType']]) {
          const series = (await api(`/stats/timeseries?granularity=${granularity}&groupBy=${groupBy}&from=${from}&to=${to}&${filter}`)).body.series as Serie[];
          expect({ filter, side, granularity, groupBy, watchCount: sumSeries(series, 'watchCount'), totalPlayMs: sumSeries(series, 'totalPlayMs') }).toEqual({
            filter, side, granularity, groupBy, watchCount: totals.watchCount, totalPlayMs: totals.totalPlayMs,
          });
        }
        // La carte de chaleur répartit exactement les mêmes visionnages.
        const cells = (await api(`/stats/heatmap?from=${from}&to=${to}&${filter}`)).body.cells as { watchCount: number }[];
        expect(cells.reduce((sum, cell) => sum + cell.watchCount, 0)).toBe(totals.watchCount);
      }
      // Les deux périodes contiguës réunies redonnent la période entière.
      const whole = (await api(`/stats/overview?from=2026-11-01&to=2026-11-23&${filter}`)).body.totals;
      expect(compare.current.totals.watchCount + compare.previous.totals.watchCount).toBe(whole.watchCount);
    }
  });

  it('compte les genres, ceux de la série pour les épisodes', async () => {
    const genres = (await api('/stats/genres')).body;
    expect(genres.items).toEqual([
      { genre: 'Science-Fiction', watchCount: 2, totalPlayMs: 75 * MINUTE },
      { genre: 'Comédie', watchCount: 1, totalPlayMs: 111 * MINUTE },
      { genre: 'Drame', watchCount: 1, totalPlayMs: 111 * MINUTE },
      { genre: 'Action', watchCount: 1, totalPlayMs: 90 * MINUTE },
    ]);
    expect(genres.withoutGenre).toEqual({ watchCount: 1, totalPlayMs: 60 * MINUTE });
  });

  it("donne les statistiques d'un utilisateur, d'un média et d'une bibliothèque", async () => {
    const user = (await api(`/users/${U1}/stats`)).body;
    expect(user.user).toEqual({ id: U1, name: 'Alice', primaryImageTag: null, isAdministrator: false, excludedFromStats: false, archived: false });
    expect(user.totals).toMatchObject({ watchCount: 3, completedCount: 2, itemCount: 3 });
    expect(user.windows).toEqual([
      { key: 'today', watchCount: 0, totalPlayMs: 0 },
      { key: 'last7Days', watchCount: 2, totalPlayMs: 201 * MINUTE },
      { key: 'last30Days', watchCount: 3, totalPlayMs: 261 * MINUTE },
      { key: 'all', watchCount: 3, totalPlayMs: 261 * MINUTE },
    ]);
    expect((await api(`/users/${UX}/stats`)).body.user.excludedFromStats).toBe(true);
    expect((await api(`/users/${UX}/stats`)).body.totals.watchCount).toBe(0);

    expect((await api(`/items/${M1}/stats`)).body.totals).toMatchObject({ watchCount: 1, completedCount: 1 });
    expect((await api(`/items/${SER}/stats`)).body).toMatchObject({ media: { type: 'Series' }, totals: { watchCount: 2, itemCount: 2 } });
    expect((await api(`/items/${SEA}/stats`)).body.totals.watchCount).toBe(2);
    expect((await api(`/items/${E2}/stats`)).body.windows[0]).toEqual({ key: 'today', watchCount: 1, totalPlayMs: 30 * MINUTE });

    const library = (await api(`/libraries/${L_TV}/stats`)).body;
    expect(library.library).toEqual({ id: L_TV, name: 'Séries', collectionType: 'tvshows', isTracked: true, archived: false });
    expect(library.itemCounts).toEqual({ Episode: 2, Season: 1, Series: 1 });
    expect(library.sizeBytes).toBe(0);
    expect(library.totals.watchCount).toBe(2);

    for (const path of [`/users/${UNKNOWN}/stats`, `/items/${UNKNOWN}/stats`, `/libraries/${UNKNOWN}/stats`]) {
      const response = await api(path);
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    }
    expect((await api('/users/alice/stats')).status).toBe(400);
  });
});
