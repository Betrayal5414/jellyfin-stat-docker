import type { Kysely } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import * as m0010 from '../../../src/db/migrations/0010-imported-start-position.js';
import { createTestDatabase, truncate } from '../support/database.js';

/**
 * Migration 0010 (reprise par position) : la position de départ des lectures importées de Jellystat
 * est lue dans leur événement d'origine. Les autres lectures et les événements ne changent pas.
 */

const db = createTestDatabase();
const USER = 'a1'.padEnd(32, '0');
const ITEM = 'b1'.padEnd(32, '0');
const T = new Date('2026-11-20T20:00:00.000Z');
/** Les migrations reçoivent une base sans schéma connu. */
const raw = db as unknown as Kysely<unknown>;

beforeEach(async () => {
  await truncate(db, ['playback_events', 'playback_sessions', 'media_items', 'users']);
  await db.insertInto('users').values({ id: USER, name: 'Alice', first_seen_at: T, last_synced_at: T }).execute();
  await db.insertInto('media_items').values({ id: ITEM, type: 'Movie', name: 'Film', first_seen_at: T, last_synced_at: T }).execute();
});
afterAll(() => db.destroy());

let next = 0;
/** Lecture et son événement d'origine (`payload` : données Jellystat ou `null`). */
async function playback(source: 'jellystat_import' | 'websocket', payload: unknown, startPositionTicks: number | null = null): Promise<number> {
  next += 1;
  const { insertId } = await db
    .insertInto('playback_sessions')
    .values({
      uid: `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`,
      source,
      user_id: USER,
      item_id: ITEM,
      started_at: T,
      ended_at: T,
      last_event_at: T,
      state: 'ended',
      start_position_ticks: startPositionTicks,
      is_estimated: source === 'jellystat_import' ? 1 : 0,
    })
    .executeTakeFirstOrThrow();
  const sessionId = Number(insertId);
  await db
    .insertInto('playback_events')
    .values({
      event_uid: `evenement-${next}`.padEnd(40, '0'),
      type: source === 'jellystat_import' ? 'imported' : 'start',
      source,
      occurred_at: T,
      received_at: T,
      session_id: sessionId,
      payload: payload === null ? null : JSON.stringify(payload),
    })
    .execute();
  return sessionId;
}

const startPosition = async (id: number) =>
  (await db.selectFrom('playback_sessions').select('start_position_ticks').where('id', '=', id).executeTakeFirstOrThrow()).start_position_ticks;

describe('migration 0010 : position de départ des lectures importées', () => {
  it('reprend PlayState.PositionTicks (nombre ou texte), sans toucher aux autres lectures', async () => {
    const imported = await playback('jellystat_import', { PlayState: { PositionTicks: 12_056_600_000 } });
    const asText = await playback('jellystat_import', { PlayState: { PositionTicks: '600000000' } });
    const fromStart = await playback('jellystat_import', { PlayState: { PositionTicks: 0 } });
    const without = await playback('jellystat_import', { PlayState: null });
    const invalid = await playback('jellystat_import', { PlayState: { PositionTicks: -5 } });
    const live = await playback('websocket', { PlayState: { PositionTicks: 999 } });
    const alreadyKnown = await playback('jellystat_import', { PlayState: { PositionTicks: 42 } }, 7);

    await m0010.up(raw);

    expect(Number(await startPosition(imported))).toBe(12_056_600_000);
    expect(Number(await startPosition(asText))).toBe(600_000_000);
    expect(Number(await startPosition(fromStart))).toBe(0);
    expect(await startPosition(without)).toBeNull();
    expect(await startPosition(invalid)).toBeNull();
    expect(await startPosition(live)).toBeNull();
    expect(Number(await startPosition(alreadyKnown))).toBe(7);
    // Une seconde exécution ne change rien.
    await m0010.up(raw);
    expect(Number(await startPosition(imported))).toBe(12_056_600_000);
  });
});
