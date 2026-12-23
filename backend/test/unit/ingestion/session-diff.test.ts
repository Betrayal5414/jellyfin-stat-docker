import { describe, expect, it } from 'vitest';
import { diffSessions, type TrackerState } from '../../../src/ingestion/session-diff.js';
import type { MediaServerSession } from '../../../src/integrations/media-server.js';

const T0 = Date.UTC(2026, 10, 23, 20, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const OPTIONS = { source: 'websocket' as const, progressIntervalMs: 30_000 };
const EP1 = 'e1'.padEnd(32, '0');
const EP2 = 'e2'.padEnd(32, '0');

function session(overrides: {
  id?: string;
  itemId?: string | null;
  positionSeconds?: number;
  isPaused?: boolean;
  playMethod?: string;
  transcoding?: unknown;
  deviceId?: string;
}): MediaServerSession {
  const itemId = overrides.itemId === undefined ? EP1 : overrides.itemId;
  return {
    id: overrides.id ?? 'session-a',
    userId: 'u'.padEnd(32, '0'),
    userName: 'Utilisateur',
    client: 'Jellyfin Web',
    deviceId: overrides.deviceId ?? 'appareil-1',
    deviceName: 'Salon',
    applicationVersion: '10.11.0',
    remoteEndPoint: '192.0.2.1',
    lastActivityAt: null,
    lastPausedAt: null,
    nowPlaying: itemId
      ? { itemId, itemType: 'Episode', name: 'Épisode', seriesId: null, seasonId: null, seriesName: null, seasonName: null, indexNumber: null, parentIndexNumber: null, productionYear: null, runtimeTicks: 3_000_000_000 }
      : null,
    playState: itemId
      ? { positionTicks: (overrides.positionSeconds ?? 0) * 10_000_000, isPaused: overrides.isPaused ?? false, playMethod: overrides.playMethod ?? 'DirectPlay' }
      : null,
    transcoding: overrides.transcoding ?? null,
    raw: { id: overrides.id ?? 'session-a', position: overrides.positionSeconds ?? 0 },
  };
}

/** Rejoue une suite d'états et renvoie les événements émis à chaque étape. */
function replay(steps: [number, MediaServerSession[]][]) {
  let state: TrackerState = new Map();
  return steps.map(([seconds, sessions]) => {
    const result = diffSessions(state, sessions, at(seconds), OPTIONS);
    state = result.state;
    return result.events.map((e) => `${e.type}@${(e.positionTicks ?? 0) / 10_000_000}`);
  });
}

describe('moteur de différences des sessions', () => {
  it('déduit démarrage, pause, reprise et arrêt', () => {
    expect(
      replay([
        [0, [session({ positionSeconds: 0 })]],
        [10, [session({ positionSeconds: 10, isPaused: true })]],
        [70, [session({ positionSeconds: 10, isPaused: true })]],
        [80, [session({ positionSeconds: 10 })]],
        [85, []],
      ]),
    ).toEqual([['start@0'], ['pause@10'], [], ['resume@10'], ['stop@10']]);
  });

  it("date les arrêts de stoppedAt quand elle est donnée, les autres événements de l'état reçu", () => {
    const first = diffSessions(new Map(), [session({ id: 'a' }), session({ id: 'b' })], at(0), OPTIONS);
    const { events } = diffSessions(first.state, [session({ id: 'b', isPaused: true })], at(400), { ...OPTIONS, stoppedAt: at(30) });
    expect(events.map((e) => [e.type, e.jellyfinSessionId, e.occurredAt, e.receivedAt])).toEqual([
      ['pause', 'b', at(400), at(400)],
      ['stop', 'a', at(30), at(400)],
    ]);
  });

  it('conserve une lecture de 3 secondes : démarrage puis arrêt', () => {
    expect(replay([[0, [session({})]], [3, [session({ itemId: null })]]])).toEqual([['start@0'], ['stop@0']]);
  });

  it("n'émet rien pour un état identique reçu de nouveau", () => {
    expect(replay([[0, [session({})]], [0, [session({})]], [1, [session({})]]])).toEqual([['start@0'], [], []]);
  });

  it('espace les événements de progression (au plus un par intervalle) et aucun en pause', () => {
    expect(
      replay([
        [0, [session({ positionSeconds: 0 })]],
        [15, [session({ positionSeconds: 15 })]],
        [30, [session({ positionSeconds: 30 })]],
        [45, [session({ positionSeconds: 45 })]],
        [60, [session({ positionSeconds: 60 })]],
        [100, [session({ positionSeconds: 60, isPaused: true })]],
        [200, [session({ positionSeconds: 60, isPaused: true })]],
      ]),
    ).toEqual([['start@0'], [], ['progress@30'], [], ['progress@60'], ['pause@60'], []]);
  });

  it('détecte un changement de qualité, sans réagir aux valeurs qui varient en continu', () => {
    const transcoding = (percent: number, height = 1080) => ({ VideoCodec: 'h264', Height: height, CompletionPercentage: percent });
    expect(
      replay([
        [0, [session({ playMethod: 'Transcode', transcoding: transcoding(1) })]],
        [5, [session({ playMethod: 'Transcode', transcoding: transcoding(40) })]],
        [10, [session({ playMethod: 'Transcode', transcoding: transcoding(60, 720) })]],
        [12, [session({ playMethod: 'DirectPlay' })]],
      ]),
    ).toEqual([['start@0'], [], ['stream_change@0'], ['stream_change@0']]);
  });

  it("traite l'épisode suivant dans la même session : fin de l'ancien, début du nouveau", () => {
    const steps: [number, MediaServerSession[]][] = [
      [0, [session({ itemId: EP1, positionSeconds: 0 })]],
      [1500, [session({ itemId: EP2, positionSeconds: 0 })]],
    ];
    let state: TrackerState = new Map();
    const results = steps.map(([s, list]) => {
      const r = diffSessions(state, list, at(s), OPTIONS);
      state = r.state;
      return r.events;
    });
    expect(results[1]?.map((e) => [e.type, e.itemId])).toEqual([
      ['item_change', EP1],
      ['start', EP2],
    ]);
    expect(results[1]?.[0]?.payload).toMatchObject({ derived: 'media_change', lastKnownSession: { id: 'session-a' } });
  });

  it('suit indépendamment des lectures simultanées', () => {
    const a = (s: number, extra = {}) => session({ id: 'a', positionSeconds: s, ...extra });
    const b = (s: number, extra = {}) => session({ id: 'b', itemId: EP2, positionSeconds: s, deviceId: 'appareil-2', ...extra });
    expect(
      replay([
        [0, [a(0)]],
        [5, [a(5), b(0)]],
        [10, [a(10, { isPaused: true }), b(5)]],
        [20, [b(15)]],
      ]),
    ).toEqual([['start@0'], ['start@0'], ['pause@10'], ['stop@10']]);
  });

  it("ignore les sessions sans lecture et celles du backend lui-même", () => {
    expect(
      replay([[0, [session({ itemId: null }), session({ id: 'backend', deviceId: 'jellyfin-stat-backend' })]]]),
    ).toEqual([[]]);
  });

  it("garde le JSON d'origine pour chaque changement d'état, mais pas pour les progressions", () => {
    let state: TrackerState = new Map();
    const payloads: [string, unknown][] = [];
    for (const [s, list] of [
      [0, [session({ positionSeconds: 0 })]],
      [30, [session({ positionSeconds: 30 })]],
      [40, [session({ positionSeconds: 40, isPaused: true })]],
      [50, []],
    ] as [number, MediaServerSession[]][]) {
      const result = diffSessions(state, list, at(s), OPTIONS);
      state = result.state;
      payloads.push(...result.events.map((e): [string, unknown] => [e.type, e.payload]));
    }
    expect(payloads.map(([type, payload]) => [type, payload === undefined ? 'sans JSON' : 'JSON'])).toEqual([
      ['start', 'JSON'],
      ['progress', 'sans JSON'],
      ['pause', 'JSON'],
      ['stop', 'JSON'],
    ]);
    const progress = diffSessions(new Map([['session-a', { ...diffSessions(new Map(), [session({})], at(0), OPTIONS).state.get('session-a')! }]]), [session({ positionSeconds: 30 })], at(30), OPTIONS).events[0];
    expect(progress).toMatchObject({ type: 'progress', positionTicks: 300_000_000, isPaused: false, playMethod: 'DirectPlay' });
  });

  it("renseigne l'événement : source, session, utilisateur, appareil, données d'origine", () => {
    const { events } = diffSessions(new Map(), [session({ positionSeconds: 42 })], at(0), OPTIONS);
    expect(events[0]).toMatchObject({
      type: 'start',
      source: 'websocket',
      occurredAt: at(0),
      jellyfinSessionId: 'session-a',
      itemId: EP1,
      deviceId: 'appareil-1',
      positionTicks: 420_000_000,
      isPaused: false,
      playMethod: 'DirectPlay',
      payload: { id: 'session-a', position: 42 },
    });
  });
});
