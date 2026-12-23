import { describe, expect, it } from 'vitest';
import { createLogger } from '../../../src/lib/logger.js';
import type { InsertEventResult } from '../../../src/repositories/playback-event.repository.js';
import { EventStore } from '../../../src/services/events/event-store.js';
import type { NormalizedPlaybackEvent, RawPlaybackEventInput } from '../../../src/services/events/raw-event.js';

/** Base simulée : clé unique sur event_uid, panne activable. */
class FakeRepository {
  readonly rows: NormalizedPlaybackEvent[] = [];
  down = false;
  delayMs = 0;

  async insert(event: NormalizedPlaybackEvent): Promise<InsertEventResult> {
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.down) throw new Error('connexion perdue');
    const index = this.rows.findIndex((row) => row.eventUid === event.eventUid);
    if (index >= 0) return { status: 'duplicate', id: index + 1 };
    this.rows.push(event);
    return { status: 'inserted', id: this.rows.length };
  }
}

const silent = createLogger({ level: 'silent', appEnv: 'test' });
const T0 = Date.UTC(2026, 10, 23, 20, 0, 0);

function playback(type: RawPlaybackEventInput['type'], offsetMs: number, positionTicks: number): RawPlaybackEventInput {
  return {
    type,
    source: 'websocket',
    occurredAt: new Date(T0 + offsetMs),
    jellyfinSessionId: 'session-1',
    itemId: 'a'.repeat(32),
    positionTicks,
    isPaused: false,
  };
}

describe('EventStore', () => {
  it('enregistre une lecture de 2 secondes sans aucun filtre', async () => {
    const repo = new FakeRepository();
    const store = new EventStore(repo, silent);
    expect((await store.record(playback('start', 0, 0))).status).toBe('inserted');
    expect((await store.record(playback('stop', 2000, 20_000_000))).status).toBe('inserted');
    expect(repo.rows.map((r) => r.type)).toEqual(['start', 'stop']);
  });

  it('ne crée qu une ligne pour un événement reçu deux fois et le compte comme doublon', async () => {
    const repo = new FakeRepository();
    const store = new EventStore(repo, silent);
    const first = await store.record(playback('start', 0, 0));
    const again = await store.record({ ...playback('start', 300, 0), source: 'polling' });
    expect(first).toEqual({ status: 'inserted', id: 1 });
    expect(again).toEqual({ status: 'duplicate', id: 1 });
    expect(repo.rows).toHaveLength(1);
    expect(store.getStats()).toMatchObject({ received: 2, inserted: 1, duplicates: 1, rejected: 0 });
  });

  it('compte les événements inexploitables sans interrompre les suivants', async () => {
    const store = new EventStore(new FakeRepository(), silent);
    expect((await store.record({ ...playback('start', 0, 0), occurredAt: new Date('x') })).status).toBe('rejected');
    expect((await store.record(playback('start', 0, 0))).status).toBe('inserted');
    expect(store.getStats()).toMatchObject({ received: 2, inserted: 1, rejected: 1 });
  });

  it("préserve l'ordre d'arrivée même pour des appels simultanés", async () => {
    const repo = new FakeRepository();
    repo.delayMs = 5;
    const store = new EventStore(repo, silent);
    await Promise.all([
      store.record(playback('start', 0, 0)),
      store.record(playback('pause', 1000, 10_000_000)),
      store.record(playback('resume', 3000, 10_000_000)),
      store.record(playback('stop', 5000, 30_000_000)),
    ]);
    expect(repo.rows.map((r) => r.type)).toEqual(['start', 'pause', 'resume', 'stop']);
  });

  it('garde les événements en attente pendant une panne de base, puis les écrit dans l ordre', async () => {
    const repo = new FakeRepository();
    const store = new EventStore(repo, silent);
    repo.down = true;
    expect((await store.record(playback('start', 0, 0))).status).toBe('pending');
    expect((await store.record(playback('pause', 1000, 10_000_000))).status).toBe('pending');
    expect(store.getStats()).toMatchObject({ pending: 2, failedWrites: 2, inserted: 0 });
    expect(store.getStats().lastError?.message).toBe('connexion perdue');

    repo.down = false;
    expect((await store.record(playback('stop', 2000, 10_000_000))).status).toBe('inserted');
    expect(repo.rows.map((r) => r.type)).toEqual(['start', 'pause', 'stop']);
    expect(store.getStats()).toMatchObject({ pending: 0, inserted: 3 });
  });

  it('peut vider la file d attente sans nouvel événement', async () => {
    const repo = new FakeRepository();
    const store = new EventStore(repo, silent);
    repo.down = true;
    await store.record(playback('start', 0, 0));
    expect(await store.flushPending()).toBe(1);
    repo.down = false;
    expect(await store.flushPending()).toBe(0);
    expect(repo.rows).toHaveLength(1);
  });

  it('borne la file d attente et signale les événements perdus', async () => {
    const repo = new FakeRepository();
    const store = new EventStore(repo, silent, { maxPending: 2 });
    repo.down = true;
    for (let i = 0; i < 3; i += 1) await store.record(playback('progress', i * 1000, i * 10_000_000));
    expect(store.getStats()).toMatchObject({ pending: 2, dropped: 1 });
    repo.down = false;
    await store.flushPending();
    expect(repo.rows.map((r) => r.positionTicks)).toEqual([10_000_000, 20_000_000]);
  });
});
