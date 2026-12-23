import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { demoId, demoIdentifiers } from '../../../src/integrations/demo/demo-catalog.js';
import { DemoCleanupRepository } from '../../../src/repositories/demo-cleanup.repository.js';
import { createTestDatabase, truncate } from '../support/database.js';

/**
 * Nettoyage des données du mode démonstration (`npm run db:clean-demo`) : seules les lignes dont
 * les identifiants viennent de `demoId` (ou les sessions de source `demo`) disparaissent.
 */

const db = createTestDatabase();
const repository = new DemoCleanupRepository(db);
const NOW = new Date('2026-11-23T16:40:00.000Z');
const seen = { first_seen_at: NOW, last_synced_at: NOW };
const real = (prefix: string) => prefix.padEnd(32, '0');
const [REAL_LIB, REAL_USER, REAL_MOVIE, REAL_DEVICE] = ['a1', 'b1', 'c1', 'f1'].map(real) as [string, string, string, string];
const DEMO = {
  library: demoId('library', 'tvshows'),
  user: demoId('user', 'Alice'),
  series: demoId('series', 0),
  season: demoId('season', 0, 1),
  episode: demoId('episode', 0, 1, 1),
  device: demoId('device', demoId('user', 'Alice')),
};
const TABLES = [
  'stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions', 'devices', 'media_files', 'media_items',
  'auth_sessions', 'users', 'libraries',
];

afterAll(() => db.destroy());

beforeEach(async () => {
  await truncate(db, TABLES);
  await db.insertInto('libraries').values([
    { id: REAL_LIB, name: 'Films', collection_type: 'movies', ...seen },
    { id: DEMO.library, name: 'Séries', collection_type: 'tvshows', ...seen },
  ]).execute();
  await db.insertInto('users').values([{ id: REAL_USER, name: 'Vraie personne', ...seen }, { id: DEMO.user, name: 'Alice', ...seen }]).execute();
  await db.insertInto('media_items').values([
    { id: REAL_MOVIE, type: 'Movie', name: 'Vrai film', library_id: REAL_LIB, ...seen },
    { id: DEMO.series, type: 'Series', name: 'Série démo', library_id: DEMO.library, ...seen },
  ]).execute();
  await db.insertInto('media_items').values({ id: DEMO.season, type: 'Season', name: 'Saison 1', library_id: DEMO.library, series_id: DEMO.series, ...seen }).execute();
  await db.insertInto('media_items').values({ id: DEMO.episode, type: 'Episode', name: 'Épisode 1', library_id: DEMO.library, series_id: DEMO.series, season_id: DEMO.season, ...seen }).execute();
  await db.insertInto('media_files').values([
    { item_id: REAL_MOVIE, path: null, size_bytes: null, bitrate: null, container: null, media_streams: null, last_synced_at: NOW },
    { item_id: DEMO.episode, path: null, size_bytes: null, bitrate: null, container: null, media_streams: null, last_synced_at: NOW },
  ]).execute();
  await db.insertInto('devices').values([
    { id: REAL_DEVICE, name: 'Télévision', client: 'Android TV', app_version: null, first_seen_at: NOW, last_seen_at: NOW },
    { id: DEMO.device, name: 'Démo', client: 'Jellyfin Web', app_version: null, first_seen_at: NOW, last_seen_at: NOW },
  ]).execute();

  const session = (n: number, values: { user: string; item: string; library: string; device: string; source: 'websocket' | 'demo' }) => ({
    uid: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    source: values.source,
    user_id: values.user,
    item_id: values.item,
    library_id: values.library,
    device_id: values.device,
    started_at: NOW,
    ended_at: NOW,
    last_event_at: NOW,
    state: 'ended' as const,
    end_reason: 'stopped' as const,
    play_duration_ms: 3_600_000,
  });
  await db.insertInto('playback_sessions').values([
    session(1, { user: REAL_USER, item: REAL_MOVIE, library: REAL_LIB, device: REAL_DEVICE, source: 'websocket' }),
    session(2, { user: DEMO.user, item: DEMO.episode, library: DEMO.library, device: DEMO.device, source: 'demo' }),
  ]).execute();
  const sessions = await db.selectFrom('playback_sessions').select(['id', 'user_id']).orderBy('id').execute();
  await db.insertInto('playback_events').values(
    sessions.map((row, index) => ({
      event_uid: `evenement-${index}`.padEnd(40, '0'),
      session_id: row.id,
      type: 'start' as const,
      source: 'websocket' as const,
      occurred_at: NOW,
      received_at: NOW,
      user_id: row.user_id,
      item_id: row.user_id === REAL_USER ? REAL_MOVIE : DEMO.episode,
      payload: null,
    })),
  ).execute();
  const watch = (user: string, item: string, library: string, series: string | null) => ({
    user_id: user, item_id: item, series_id: series, library_id: library, media_type: series ? 'Episode' : 'Movie',
    first_started_at: NOW, last_ended_at: NOW, watched_at: NOW, session_count: 1, total_play_ms: 3_600_000, max_completion: 1,
    completion_estimated: 0 as const, is_counted: 1 as const, is_completed: 1 as const,
    local_date: '2026-11-23', local_week: '2026-W48', local_month: '2026-11', local_year: 2026, local_hour: 17, local_dow: 1, settings_version: 1,
  });
  await db.insertInto('stat_watches').values([watch(REAL_USER, REAL_MOVIE, REAL_LIB, null), watch(DEMO.user, DEMO.episode, DEMO.library, DEMO.series)]).execute();
  const watches = await db.selectFrom('stat_watches').select('id').orderBy('id').execute();
  await db.insertInto('stat_watch_sessions').values(watches.map((row, index) => ({ watch_id: row.id, session_id: sessions[index]!.id }))).execute();
});

const remaining = async (table: 'libraries' | 'users' | 'media_items' | 'devices' | 'playback_sessions' | 'playback_events' | 'stat_watches' | 'media_files') =>
  Number((await db.selectFrom(table).select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);

describe('nettoyage des données de démonstration', () => {
  it('reconnaît les identifiants de la démo (catalogue, utilisateurs, appareils)', () => {
    const ids = demoIdentifiers();
    expect(ids.libraryIds).toEqual([demoId('library', 'movies'), DEMO.library]);
    expect(ids.userIds).toContain(DEMO.user);
    expect(ids.itemIds).toEqual(expect.arrayContaining([DEMO.series, DEMO.season, DEMO.episode]));
    expect(ids.deviceIds).toContain(DEMO.device);
    expect(ids.itemIds).not.toContain(REAL_MOVIE);
  });

  it('simule sans rien supprimer, puis ne supprime que la démo, en gardant les données réelles', async () => {
    const expected = {
      stat_watch_sessions: 1, stat_watches: 1, playback_events: 1, playback_sessions: 1, devices: 1, media_files: 1,
      media_items: 3, auth_sessions: 0, users: 1, libraries: 1,
    };
    expect(await repository.count(demoIdentifiers())).toEqual(expected);
    expect(await remaining('media_items')).toBe(4);

    expect(await repository.delete(demoIdentifiers())).toEqual(expected);
    expect(await db.selectFrom('libraries').select('id').execute()).toEqual([{ id: REAL_LIB }]);
    expect(await db.selectFrom('users').select('id').execute()).toEqual([{ id: REAL_USER }]);
    expect(await db.selectFrom('media_items').select('id').execute()).toEqual([{ id: REAL_MOVIE }]);
    expect(await db.selectFrom('devices').select('id').execute()).toEqual([{ id: REAL_DEVICE }]);
    for (const table of ['playback_sessions', 'playback_events', 'stat_watches', 'media_files'] as const) expect(await remaining(table)).toBe(1);

    // Une seconde exécution ne trouve plus rien.
    expect(Object.values(await repository.count(demoIdentifiers())).every((n) => n === 0)).toBe(true);
  });
});
