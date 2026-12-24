import type {
  HistoryListResponse,
  HistoryWatchListResponse,
  LibraryListResponse,
  LiveSessionsResponse,
  StatsOverviewResponse,
  UserListResponse,
} from '@contracts';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { replayDemoHistory } from '../../../src/services/sync/demo-history.js';
import { ensureTestAccount } from '../support/account.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Parcours de bout en bout en mode démonstration (phase 22) : la source simulée remplace Jellyfin,
 * tout le reste est la chaîne réelle (suivi, événements, sessions, statistiques, API), sur la base
 * MariaDB de test. Aucun serveur Jellyfin n'est nécessaire.
 */

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const PASSWORD = 'secours-tres-long-123';
const MINUTE = 60_000;
const TABLES = [
  'stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'users', 'libraries',
  'devices', 'app_settings', 'sync_runs', 'sync_jobs', 'auth_sessions',
];

let deps: AppDependencies | null = null;

beforeEach(() => truncate(db, TABLES));
afterEach(async () => {
  await deps?.realtime.stop();
  await deps?.scheduler.stop();
  deps = null;
});
afterAll(() => db.destroy());

/** Application en mode démonstration, à l'heure donnée par `now`, avec un compte connecté. */
async function demoApp(now: () => Date) {
  deps = buildDependencies(loadTestConfig({ DATA_SOURCE: 'demo' }), logger, db, {
    now,
    realtimeOptions: { pollActiveMs: 2, pollIdleMs: 2 },
  });
  const app: Express = createApp(deps);
  await ensureTestAccount(db, 'secours', PASSWORD);
  const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password: PASSWORD });
  const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
  const get = async <T>(path: string): Promise<T> => {
    const response = await request(app).get(`/api/v1${path}`).set('Cookie', cookie);
    expect(response.status, path).toBe(200);
    return response.body as T;
  };
  return { deps, get };
}

async function waitFor(condition: () => boolean, timeoutMs = 3_000): Promise<void> {
  const limit = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > limit) throw new Error('condition non atteinte à temps');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/** Totaux des visionnages comptés, lus directement en base (référence des vérifications). */
async function countedWatches() {
  const row = await db
    .selectFrom('stat_watches')
    .select((eb) => [eb.fn.countAll<number>().as('n'), eb.fn.sum<number>('total_play_ms').as('ms')])
    .where('is_counted', '=', 1)
    .executeTakeFirstOrThrow();
  return { watchCount: Number(row.n), totalPlayMs: Number(row.ms ?? 0) };
}

describe('parcours de bout en bout en mode démonstration', () => {
  it('du simulateur aux statistiques : lectures en direct, historique, visionnages et chiffres concordants', { timeout: 120_000 }, async () => {
    const start = Date.UTC(2026, 10, 23, 18, 0);
    let clock = new Date(start);
    const { deps: d, get } = await demoApp(() => clock);

    const catalog = await d.scheduler.runOnce('catalog_full', 'manual');
    expect(catalog.status).toBe('success');
    await d.sessionBuilder.initialize();
    d.realtime.start();

    // Trois heures simulées, un état par minute ; « Sessions en direct » consultée toutes les 10 min.
    let liveSeen = 0;
    let pausedSeen = false;
    for (let step = 0; step <= 180; step += 1) {
      clock = new Date(start + step * 60_000);
      await waitFor(() => d.realtime.getStatus().lastSnapshotAt?.getTime() === clock.getTime());
      if (step % 10 === 0) {
        const live = await get<LiveSessionsResponse>('/live/sessions');
        expect(live.realtime).toMatchObject({ mode: 'polling', connected: true, detail: 'demo mode', detailKey: 'realtime.demo' });
        liveSeen = Math.max(liveSeen, live.sessions.length);
        pausedSeen ||= live.sessions.some((session) => session.state === 'paused');
        for (const session of live.sessions) expect(session.user.name && session.item.name).toBeTruthy();
      }
    }
    await d.realtime.stop();
    await d.eventStore.flushPending();
    await d.statsUpdater.refreshPending();
    expect(liveSeen).toBeGreaterThan(0);

    // Historique : seulement des lectures simulées, chacune rattachée à ses événements.
    const history = await get<HistoryListResponse>('/history?limit=200');
    expect(history.total).toBeGreaterThan(2);
    expect(history.items.every((session) => session.source === 'demo')).toBe(true);
    const ended = history.items.filter((session) => session.state === 'ended');
    expect(ended.length).toBeGreaterThan(0);
    expect(ended.every((session) => session.playDurationMs > 0 && session.endedAt !== null)).toBe(true);
    const orphans = await db.selectFrom('playback_events').select('id').where('session_id', 'is', null).execute();
    expect(orphans).toHaveLength(0);

    // Visionnages : jamais plus que de lectures ; chaque lecture dans un seul visionnage.
    const watches = await get<HistoryWatchListResponse>('/history/watches?limit=200');
    expect(watches.total).toBeLessThanOrEqual(history.total);
    const sessionIds = watches.items.flatMap((watch) => watch.sessions.map((session) => session.id));
    expect(new Set(sessionIds).size).toBe(history.total);

    // Statistiques : la vue d'ensemble reprend exactement les visionnages comptés.
    const reference = await countedWatches();
    expect(reference.watchCount).toBeGreaterThan(0);
    const overview = await get<StatsOverviewResponse>('/stats/overview');
    expect(overview.totals).toMatchObject(reference);

    // La reconstruction complète (chaque nuit) donne les mêmes chiffres que la tenue à jour continue.
    await d.statsUpdater.rebuildAll();
    expect((await get<StatsOverviewResponse>('/stats/overview')).totals).toEqual(overview.totals);
    // Seuls des chiffres de démonstration, avec au moins une pause observée en direct ou en base.
    const paused = await db.selectFrom('playback_sessions').select('id').where('pause_duration_ms', '>', 0).execute();
    expect(pausedSeen || paused.length > 0).toBe(true);
  });

  it('base de démonstration (comme « db:demo ») : toutes les adresses des pages répondent, chiffres concordants', { timeout: 120_000 }, async () => {
    const now = new Date(Date.UTC(2026, 10, 23, 12, 0));
    const { deps: d, get } = await demoApp(() => now);
    expect((await d.scheduler.runOnce('catalog_full', 'manual')).status).toBe('success');
    await d.sessionBuilder.initialize();
    await replayDemoHistory(d.eventStore, d.sessionBuilder, { from: new Date(now.getTime() - 12 * 60 * MINUTE), to: now, stepMs: MINUTE });
    await d.eventStore.flushPending();
    await d.statsUpdater.refreshPending();

    const reference = await countedWatches();
    expect(reference.watchCount).toBeGreaterThan(5);

    // Tableau de bord.
    const overview = await get<StatsOverviewResponse>('/stats/overview');
    expect(overview.totals).toMatchObject(reference);
    for (const path of [
      '/stats/timeseries?granularity=day',
      '/stats/top-media?type=Movie&limit=5',
      '/stats/top-media?type=Series&limit=5',
      '/stats/play-methods',
      '/stats/top-clients?limit=100',
      '/items/recently-added?type=Movie',
      '/history/watches?limit=8&includeShort=false',
    ]) {
      await get(path);
    }
    // Répartitions du tableau de bord : par type et par bibliothèque, les parts font le total.
    const sum = (entries: { watchCount: number; totalPlayMs: number }[]) =>
      entries.reduce((total, entry) => ({ watchCount: total.watchCount + entry.watchCount, totalPlayMs: total.totalPlayMs + entry.totalPlayMs }), { watchCount: 0, totalPlayMs: 0 });
    expect(sum(overview.byMediaType)).toEqual(reference);
    expect(sum(overview.byLibrary)).toEqual(reference);

    // Utilisateurs : la somme des fiches fait le total ; chaque fiche répond.
    const users = await get<UserListResponse>('/users');
    const active = users.items.filter((user) => user.watchCount > 0);
    expect(active.length).toBeGreaterThan(0);
    expect(sum(active)).toEqual(reference);
    for (const entry of active) await get(`/users/${entry.user.id}/stats`);

    // Bibliothèques : même concordance (aucune lecture sans bibliothèque en démonstration) ; chaque fiche répond.
    const libraries = await get<LibraryListResponse>('/libraries');
    expect(sum(libraries.items)).toEqual(reference);
    for (const library of libraries.items) await get(`/libraries/${library.id}/stats`);

    // Films et séries : catalogue, fiche et statistiques d'un média regardé.
    const watched = await db.selectFrom('stat_watches').select(['item_id', 'series_id', 'media_type']).where('is_counted', '=', 1).execute();
    const movie = watched.find((watch) => watch.media_type === 'Movie');
    const series = watched.find((watch) => watch.series_id !== null)?.series_id;
    await get('/items?type=Movie');
    if (movie) {
      await get(`/items/${movie.item_id}`);
      await get(`/items/${movie.item_id}/stats`);
    }
    if (series) {
      await get(`/items/${series}`);
      await get(`/items/${series}/stats`);
      await get(`/items/${series}/episodes`);
    }

    // Historique, rapports, sessions en direct et paramètres.
    for (const path of [
      '/history?limit=50',
      '/history/filters',
      '/stats/timeseries?granularity=month',
      '/stats/heatmap',
      '/stats/top-users',
      '/live/sessions',
      '/settings/stats',
    ]) {
      await get(path);
    }
  });
});
