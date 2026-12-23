import type { Kysely } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import * as m0011 from '../../../src/db/migrations/0011-watch-date.js';
import { createTestDatabase, truncate } from '../support/database.js';

/**
 * Migration 0011 (date d'un visionnage) : la colonne `watched_at` reçoit le début du visionnage, la
 * date utilisée jusque-là, et la version des paramètres augmente pour que le démarrage relance la
 * reconstruction. Rejouée sur une base déjà migrée : on la retire (`down`), puis on la rajoute (`up`).
 */

const db = createTestDatabase();
const USER = 'a1'.padEnd(32, '0');
const ITEM = 'b1'.padEnd(32, '0');
const START = new Date('2026-11-20T20:00:00.000Z');
const END = new Date('2026-11-22T21:30:00.000Z');
/** Les migrations reçoivent une base sans schéma connu. */
const raw = db as unknown as Kysely<unknown>;

beforeEach(async () => {
  await truncate(db, ['stat_watch_sessions', 'stat_watches', 'media_items', 'users', 'app_settings']);
  await db.insertInto('users').values({ id: USER, name: 'Alice', first_seen_at: START, last_synced_at: START }).execute();
  await db.insertInto('media_items').values({ id: ITEM, type: 'Movie', name: 'Film', first_seen_at: START, last_synced_at: START }).execute();
  await db.insertInto('stat_watches').values({
    user_id: USER, item_id: ITEM, series_id: null, library_id: null, media_type: 'Movie',
    first_started_at: START, last_ended_at: END, watched_at: END, session_count: 2, total_play_ms: 3_600_000, max_completion: 1,
    completion_estimated: 0, is_counted: 1, is_completed: 1, local_date: '2026-11-22', local_week: '2026-W47', local_month: '2026-11',
    local_year: 2026, local_hour: 22, local_dow: 7, settings_version: 1,
  }).execute();
});
afterAll(() => db.destroy());

const storedVersion = async () => {
  const row = await db.selectFrom('app_settings').select('value').where('key', '=', 'stats').executeTakeFirstOrThrow();
  return (JSON.parse(row.value as unknown as string) as { version: number }).version;
};

describe('migration 0011 : date de référence des visionnages', () => {
  it('ajoute watched_at, rempli avec le début du visionnage', async () => {
    await m0011.down(raw);
    await m0011.up(raw);
    const row = await db.selectFrom('stat_watches').select(['first_started_at', 'watched_at']).executeTakeFirstOrThrow();
    expect(row.watched_at).toEqual(START);
    expect(row.watched_at).toEqual(row.first_started_at);
  });

  it('augmente la version des paramètres enregistrés, sans toucher à leurs valeurs', async () => {
    await db.insertInto('app_settings').values({ key: 'stats', value: JSON.stringify({ minPlaySeconds: 45, version: 3 }) }).execute();
    await m0011.down(raw);
    await m0011.up(raw);
    expect(await storedVersion()).toBe(4);
    const row = await db.selectFrom('app_settings').select('value').where('key', '=', 'stats').executeTakeFirstOrThrow();
    expect(JSON.parse(row.value as unknown as string)).toMatchObject({ minPlaySeconds: 45 });
  });

  it('sans paramètres enregistrés : rien à augmenter', async () => {
    await m0011.down(raw);
    await m0011.up(raw);
    expect(await db.selectFrom('app_settings').selectAll().execute()).toEqual([]);
  });
});
