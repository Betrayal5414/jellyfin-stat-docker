import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { SettingsRepository } from '../../../src/repositories/settings.repository.js';
import { createTestDatabase, truncate } from '../support/database.js';

/**
 * POC Kysely + mysql2 + MariaDB (décision D2) : vérifie les comportements dont dépend le projet.
 */
const db = createTestDatabase();
afterAll(() => db.destroy());

const TABLES = ['app_settings', 'media_items', 'libraries', 'users', 'playback_sessions'];
beforeEach(() => truncate(db, TABLES));

const now = new Date('2026-11-23T10:15:30.123Z');

async function insertLibraryAndMovie(runtimeTicks: number) {
  await db
    .insertInto('libraries')
    .values({ id: 'a'.repeat(32), name: 'Films', collection_type: 'movies', primary_image_tag: null, archived_at: null, first_seen_at: now, last_synced_at: now })
    .execute();
  await db
    .insertInto('media_items')
    .values({
      id: 'b'.repeat(32),
      type: 'Movie',
      library_id: 'a'.repeat(32),
      series_id: null,
      season_id: null,
      name: 'Film « accentué » 🎬',
      sort_name: null,
      index_number: null,
      parent_index_number: null,
      runtime_ticks: runtimeTicks,
      production_year: 2026,
      premiere_date: null,
      end_date: null,
      date_created: now,
      community_rating: 7.845,
      official_rating: null,
      status: null,
      genres: JSON.stringify(['Drame', 'Comédie']),
      image_tags: null,
      primary_blurhash: null,
      archived_at: null,
      first_seen_at: now,
      last_synced_at: now,
    })
    .execute();
}

describe('compatibilité Kysely / MariaDB', () => {
  it('stocke les dates en UTC avec une précision à la milliseconde', async () => {
    await insertLibraryAndMovie(1);
    const row = await db.selectFrom('libraries').select('first_seen_at').executeTakeFirstOrThrow();
    expect(row.first_seen_at).toBeInstanceOf(Date);
    expect(row.first_seen_at.toISOString()).toBe('2026-11-23T10:15:30.123Z');

    const raw = await sql<{ v: string }>`SELECT DATE_FORMAT(first_seen_at, '%Y-%m-%d %H:%i:%s.%f') AS v FROM libraries`.execute(db);
    expect(raw.rows[0]?.v).toBe('2026-11-23 10:15:30.123000');
  });

  it('renvoie les BIGINT (ticks) et DECIMAL en nombres', async () => {
    await insertLibraryAndMovie(56_157_120_000);
    const row = await db.selectFrom('media_items').select(['runtime_ticks', 'community_rating', 'name']).executeTakeFirstOrThrow();
    expect(row.runtime_ticks).toBe(56_157_120_000);
    expect(row.community_rating).toBe(7.845);
    expect(row.name).toBe('Film « accentué » 🎬');
  });

  it('enregistre et relit du JSON, et refuse un JSON invalide', async () => {
    await insertLibraryAndMovie(1);
    const row = await db.selectFrom('media_items').select('genres').executeTakeFirstOrThrow();
    expect(JSON.parse(row.genres ?? 'null')).toEqual(['Drame', 'Comédie']);

    await expect(
      db.updateTable('media_items').set({ genres: '{pas du json' }).execute(),
    ).rejects.toThrow();
  });

  it('fait des upserts idempotents (ON DUPLICATE KEY UPDATE)', async () => {
    const settings = new SettingsRepository(db);
    await settings.set('exemple', { valeur: 1 });
    await settings.set('exemple', { valeur: 2, liste: ['a'] });
    expect(await settings.get('exemple')).toEqual({ valeur: 2, liste: ['a'] });
    expect(await settings.get('absent')).toBeUndefined();
    const count = await db.selectFrom('app_settings').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
    expect(Number(count.n)).toBe(1);
  });

  it("applique l'intégrité référentielle", async () => {
    await expect(
      db
        .insertInto('media_items')
        .values({
          id: 'c'.repeat(32), type: 'Episode', library_id: 'f'.repeat(32), series_id: null, season_id: null, name: 'Orphelin',
          sort_name: null, index_number: null, parent_index_number: null, runtime_ticks: null, production_year: null,
          premiere_date: null, end_date: null, date_created: null, community_rating: null, official_rating: null,
          status: null, genres: null, image_tags: null, primary_blurhash: null, archived_at: null, first_seen_at: now, last_synced_at: now,
        })
        .execute(),
    ).rejects.toThrow(/foreign key/i);
  });

  it('refuse une session dont la fin précède le début (contrainte CHECK)', async () => {
    await insertLibraryAndMovie(1);
    await db
      .insertInto('users')
      .values({ id: 'd'.repeat(32), name: 'Utilisateur', primary_image_tag: null, last_login_at: null, last_activity_at: null, archived_at: null, first_seen_at: now, last_synced_at: now })
      .execute();
    await expect(
      db
        .insertInto('playback_sessions')
        .values({
          uid: '00000000-0000-4000-8000-000000000001', source: 'demo', legacy_id: null, jellyfin_session_id: null,
          user_id: 'd'.repeat(32), item_id: 'b'.repeat(32), series_id: null, season_id: null, library_id: 'a'.repeat(32),
          device_id: null, client: null, app_version: null, remote_endpoint: null, play_method: null, transcode_info: null,
          media_streams: null, started_at: now, ended_at: new Date(now.getTime() - 1000), last_event_at: now,
          state: 'ended', end_reason: 'stopped', start_position_ticks: null, end_position_ticks: null,
          max_position_ticks: null, runtime_ticks: null,
        })
        .execute(),
    ).rejects.toThrow(/constraint/i);
  });
});
