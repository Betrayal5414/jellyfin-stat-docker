import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import type { RawPlaybackEventInput } from '../../../src/services/events/raw-event.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

const db = createTestDatabase();
const PASSWORD = 'secours-tres-long-123';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };
const ITEM = '711eb6f8f68083b168f7be321fbc1718';
const USER = '29cf89a8fa7e4b2593d49a93b8d14e22';
const T0 = Date.UTC(2026, 10, 23, 20, 0, 0);

let deps: AppDependencies;
let app: Express;

function playback(type: RawPlaybackEventInput['type'], offsetMs: number, positionTicks: number, payload?: unknown): RawPlaybackEventInput {
  return {
    type,
    source: 'websocket',
    occurredAt: new Date(T0 + offsetMs),
    jellyfinSessionId: 'abcdef0123456789abcdef0123456789',
    userId: USER,
    itemId: ITEM,
    deviceId: 'appareil-salon',
    positionTicks,
    isPaused: type === 'pause',
    playMethod: 'DirectPlay',
    payload: payload ?? { PlayState: { PositionTicks: positionTicks } },
  };
}

async function loginCookie(): Promise<string> {
  await ensureTestAccount(db, 'secours', PASSWORD);
  const response = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
  return (response.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
}

beforeAll(async () => {
  const config = loadTestConfig();
  deps = buildDependencies(config, createLogger({ level: 'silent', appEnv: 'test' }), db);
  app = createApp(deps);
});

afterAll(() => db.destroy());

beforeEach(async () => {
  await truncate(db, ['playback_events', 'auth_sessions']);
  // Compteurs repartant de zéro pour chaque test.
  deps = { ...deps, eventStore: buildDependencies(deps.config, deps.logger, db).eventStore };
});

describe('enregistrement des événements bruts (MariaDB)', () => {
  it('conserve une lecture de 2 secondes : démarrage et arrêt', async () => {
    await deps.eventStore.record(playback('start', 0, 0));
    await deps.eventStore.record(playback('stop', 2000, 20_000_000));
    const rows = await db.selectFrom('playback_events').selectAll().orderBy('id').execute();
    expect(rows.map((r) => [r.type, r.position_ticks])).toEqual([
      ['start', 0],
      ['stop', 20_000_000],
    ]);
    expect(rows[1]?.occurred_at.getTime()! - rows[0]?.occurred_at.getTime()!).toBe(2000);
  });

  it('ne crée qu une ligne pour un événement reçu deux fois (clé unique en base)', async () => {
    const first = await deps.eventStore.record(playback('start', 0, 0));
    const second = await deps.eventStore.record({ ...playback('start', 600, 0), source: 'polling' });
    expect(first.status).toBe('inserted');
    expect(second).toEqual({ status: 'duplicate', id: 'id' in first ? first.id : -1 });
    expect(await db.selectFrom('playback_events').selectAll().execute()).toHaveLength(1);
    expect(deps.eventStore.getStats()).toMatchObject({ received: 2, inserted: 1, duplicates: 1 });
  });

  it('conserve les données d origine intactes (texte accentué, imbrication, nombres, null)', async () => {
    const payload = {
      NowPlayingItem: { Name: 'Épisode « spécial » 🎬', RunTimeTicks: 36_458_880_000, Genres: [] },
      PlayState: { PositionTicks: 12_345_678_901, IsPaused: false, SubtitleStreamIndex: null },
      TranscodingInfo: { Bitrate: 2_606_096, CompletionPercentage: 87.9989621645643 },
    };
    await deps.eventStore.record(playback('progress', 30_000, 12_345_678_901, payload));
    const [stored] = await deps.playbackEvents.list({ limit: 1 });
    expect(stored?.payload).toEqual(payload);
  });

  it('stocke les données d origine dans une colonne compressée qui refuse un JSON invalide', async () => {
    const { sql } = await import('kysely');
    const created = await sql<{ 'Create Table': string }>`SHOW CREATE TABLE playback_events`.execute(db);
    const ddl = created.rows[0]?.['Create Table'] ?? '';
    expect(ddl).toMatch(/`payload` longtext \/\*M!100301 COMPRESSED\*\//);
    expect(ddl).toContain('ck_playback_events_payload_json');

    await expect(
      sql`INSERT INTO playback_events (event_uid, type, source, occurred_at, received_at, payload)
          VALUES (${'x'.repeat(40)}, 'start', 'demo', NOW(3), NOW(3), '{pas du json')`.execute(db),
    ).rejects.toThrow(/ck_playback_events_payload_json/);
  });

  it('enregistre un événement même avec des valeurs hors format (mises à null, gardées dans le JSON)', async () => {
    await deps.eventStore.record({ ...playback('start', 0, 0), userId: 'inconnu', itemId: 'ABC-DEF' });
    const [stored] = await deps.playbackEvents.list({ limit: 1 });
    expect(stored).toMatchObject({ type: 'start', userId: null, itemId: null });
  });
});

describe('GET /api/v1/events', () => {
  it('exige une session', async () => {
    expect((await request(app).get('/api/v1/events')).status).toBe(401);
  });

  it('liste du plus récent au plus ancien, avec filtres et pagination par curseur', async () => {
    const types: RawPlaybackEventInput['type'][] = ['start', 'pause', 'resume', 'progress', 'stop'];
    for (const [i, type] of types.entries()) await deps.eventStore.record(playback(type, i * 10_000, i * 100_000_000));
    await deps.eventStore.record({ ...playback('start', 0, 0), itemId: 'b'.repeat(32) });

    const cookie = await loginCookie();
    const page1 = await request(app).get('/api/v1/events?limit=2').set('Cookie', cookie);
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.items[0]).toMatchObject({ type: 'start', itemId: 'b'.repeat(32), source: 'websocket' });
    expect(page1.body.items[1]).toMatchObject({ type: 'stop', positionTicks: 400_000_000, occurredAt: '2026-11-23T20:00:40.000Z' });

    const page2 = await request(app).get(`/api/v1/events?limit=2&before=${page1.body.nextCursor}`).set('Cookie', cookie);
    expect(page2.body.items.map((e: { type: string }) => e.type)).toEqual(['progress', 'resume']);

    const filtered = await request(app).get(`/api/v1/events?itemId=${ITEM}&type=pause`).set('Cookie', cookie);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0]).toMatchObject({ type: 'pause', isPaused: true });
    expect(filtered.body.nextCursor).toBeNull();
  });

  it('valide les paramètres', async () => {
    const cookie = await loginCookie();
    for (const query of ['limit=0', 'limit=500', 'type=inconnu', 'userId=pas-un-id']) {
      const response = await request(app).get(`/api/v1/events?${query}`).set('Cookie', cookie);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});
