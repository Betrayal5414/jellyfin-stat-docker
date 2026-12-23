import type { Kysely } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import * as m0016 from '../../../src/db/migrations/0016-activity-log-links.js';
import type { MediaSource } from '../../../src/db/schema.js';
import { createTestDatabase, truncate } from '../support/database.js';

/**
 * Migration 0016 : chaque paire du journal d'activité est rattachée à la session la plus proche,
 * et non plus à la plus ancienne de celles qui la couvrent. Les sessions ne changent pas.
 */

const db = createTestDatabase();
const USER = 'a1'.padEnd(32, '0');
const ITEM = 'b1'.padEnd(32, '0');
const T0 = Date.UTC(2026, 11, 19, 0, 0, 0);
const second = (n: number) => new Date(T0 + n * 1000);
/** Les migrations reçoivent une base sans schéma connu. */
const raw = db as unknown as Kysely<unknown>;

beforeEach(async () => {
  await truncate(db, ['playback_events', 'playback_sessions', 'media_items', 'users']);
  await db.insertInto('users').values({ id: USER, name: 'Alice', first_seen_at: second(0), last_synced_at: second(0) }).execute();
  await db.insertInto('media_items').values({ id: ITEM, type: 'Movie', name: 'Film', first_seen_at: second(0), last_synced_at: second(0) }).execute();
});
afterAll(() => db.destroy());

let next = 0;
async function session(source: MediaSource, start: number, end: number): Promise<number> {
  next += 1;
  const { insertId } = await db
    .insertInto('playback_sessions')
    .values({
      uid: `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`,
      source,
      user_id: USER,
      item_id: ITEM,
      started_at: second(start),
      ended_at: second(end),
      last_event_at: second(end),
      state: 'ended',
    })
    .executeTakeFirstOrThrow();
  return Number(insertId);
}

async function event(source: MediaSource, type: 'start' | 'stop', at: number, sessionId: number): Promise<number> {
  next += 1;
  const { insertId } = await db
    .insertInto('playback_events')
    .values({
      event_uid: `evenement-${next}`.padEnd(40, '0'),
      type,
      source,
      occurred_at: second(at),
      received_at: second(at),
      user_id: USER,
      item_id: ITEM,
      session_id: sessionId,
    })
    .executeTakeFirstOrThrow();
  return Number(insertId);
}

const links = async () =>
  (await db.selectFrom('playback_events').select(['id', 'session_id']).orderBy('id').execute()).map((e) => Number(e.session_id));

describe('migration 0016 : rattachement des lectures du journal d’activité', () => {
  it('rattache chaque paire à la session la plus proche, sans toucher au reste', async () => {
    // Cas réel (Wholphin, 19/12/2026) : 38 s, puis reprise 3 s plus tard ; les deux paires reliées à la première.
    const first = await session('websocket', 600.03, 638.13);
    const resumed = await session('websocket', 640.8, 7741.8);
    await event('websocket', 'start', 600.03, first);
    await event('activity_log', 'start', 600, first);
    await event('activity_log', 'stop', 638.1, first);
    await event('activity_log', 'start', 640.8, first);
    await event('activity_log', 'stop', 7741.77, first);
    // Lecture créée par le rattrapage, collée à la précédente : elle garde ses événements.
    const created = await session('activity_log', 7750, 7800);
    await event('activity_log', 'start', 7750, created);
    await event('activity_log', 'stop', 7800, created);

    await m0016.up(raw);
    const expected = [first, first, first, resumed, resumed, created, created];
    expect(await links()).toEqual(expected);

    // Une seconde exécution ne change rien.
    await m0016.up(raw);
    expect(await links()).toEqual(expected);
  });

  it('lecture vue en trois morceaux en direct : démarrage au premier, arrêt au dernier', async () => {
    // Cas réel (14/12/2026) : une seule lecture dans le journal, trois sessions suivies en direct.
    const piece1 = await session('websocket', 1000.004, 1005.8);
    await session('websocket', 1007.05, 1039.4);
    const piece3 = await session('websocket', 1040.07, 7461.4);
    await event('activity_log', 'start', 1000, piece1);
    await event('activity_log', 'stop', 7461.37, piece1);

    await m0016.up(raw);
    expect(await links()).toEqual([piece1, piece3]);
  });
});
