import { describe, expect, it } from 'vitest';
import {
  computeEventUid,
  normalizeEvent,
  serializePayload,
  type NormalizedPlaybackEvent,
  type RawPlaybackEventInput,
} from '../../../src/services/events/raw-event.js';

const now = new Date('2026-11-23T20:00:00.000Z');
const ITEM = '711eb6f8f68083b168f7be321fbc1718';

function event(overrides: Partial<RawPlaybackEventInput> = {}): RawPlaybackEventInput {
  return {
    type: 'start',
    source: 'websocket',
    occurredAt: new Date('2026-11-23T20:00:00.400Z'),
    jellyfinSessionId: 'abcdef0123456789abcdef0123456789',
    userId: '29cf89a8fa7e4b2593d49a93b8d14e22',
    itemId: ITEM,
    deviceId: 'appareil-1',
    positionTicks: 0,
    isPaused: false,
    playMethod: 'DirectPlay',
    payload: { origine: true },
    ...overrides,
  };
}

function normalized(input: RawPlaybackEventInput): NormalizedPlaybackEvent {
  const result = normalizeEvent(input, now);
  if ('error' in result) throw new Error(result.error);
  return result;
}

describe('empreinte de déduplication', () => {
  it('est identique pour le même état reçu deux fois, quelle que soit la source', () => {
    const a = computeEventUid(event());
    expect(a).toMatch(/^[0-9a-f]{40}$/);
    expect(computeEventUid(event({ source: 'polling', occurredAt: new Date('2026-11-23T20:00:00.900Z') }))).toBe(a);
  });

  it("change dès que l'état observé change", () => {
    const base = computeEventUid(event());
    expect(computeEventUid(event({ type: 'pause' }))).not.toBe(base);
    expect(computeEventUid(event({ positionTicks: 10_000_000 }))).not.toBe(base);
    expect(computeEventUid(event({ isPaused: true }))).not.toBe(base);
    expect(computeEventUid(event({ occurredAt: new Date('2026-11-23T20:00:01.000Z') }))).not.toBe(base);
    expect(computeEventUid(event({ itemId: 'b'.repeat(32) }))).not.toBe(base);
  });

  it('accepte une clé explicite (import)', () => {
    expect(computeEventUid(event({ dedupKey: 'jellystat:48fefb37' }))).toBe(
      computeEventUid(event({ dedupKey: 'jellystat:48fefb37', type: 'imported', source: 'jellystat_import' })),
    );
  });
});

describe('normalisation (jamais de rejet pour une valeur hors format)', () => {
  it('normalise les identifiants Jellyfin et met à null ceux qui n en sont pas', () => {
    const result = normalized(event({ userId: '29CF89A8-FA7E-4B25-93D4-9A93B8D14E22', itemId: 'pas-un-id' }));
    expect(result.userId).toBe('29cf89a8fa7e4b2593d49a93b8d14e22');
    expect(result.itemId).toBeNull();
    expect(JSON.parse(result.payloadJson ?? 'null')).toEqual({ origine: true });
  });

  it('neutralise les valeurs incompatibles avec les colonnes', () => {
    const result = normalized(
      event({
        positionTicks: -5,
        jellyfinSessionId: 'session avec espaces',
        playMethod: 'MéthodeBeaucoupTropLongue',
        deviceId: 'x'.repeat(300),
      }),
    );
    expect(result.positionTicks).toBeNull();
    expect(result.jellyfinSessionId).toBeNull();
    expect(result.playMethod).toBeNull();
    expect(result.deviceId).toHaveLength(255);
    expect(normalized(event({ positionTicks: 1.5 })).positionTicks).toBeNull();
  });

  it("date de réception par défaut : l'instant d'enregistrement", () => {
    expect(normalized(event()).receivedAt).toEqual(now);
    const received = new Date('2026-11-23T20:00:01.000Z');
    expect(normalized(event({ receivedAt: received })).receivedAt).toEqual(received);
  });

  it('signale uniquement un type, une source ou une date inexploitables', () => {
    expect(normalizeEvent(event({ type: 'inconnu' as 'start' }), now)).toEqual({ error: "type d'événement inconnu : inconnu" });
    expect(normalizeEvent(event({ source: 'ailleurs' as 'demo' }), now)).toEqual({ error: 'source inconnue : ailleurs' });
    expect(normalizeEvent(event({ occurredAt: new Date('invalide') }), now)).toEqual({ error: "date de l'événement invalide" });
  });
});

describe('données d origine', () => {
  it('conserve tout le contenu, y compris les grands entiers', () => {
    expect(serializePayload({ a: 'é🎬', b: [1, null, { c: true }], d: 10n ** 20n })).toBe(
      '{"a":"é🎬","b":[1,null,{"c":true}],"d":"100000000000000000000"}',
    );
    expect(serializePayload(undefined)).toBeNull();
  });

  it('remplace une valeur non sérialisable par une trace explicite au lieu de perdre l événement', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(JSON.parse(serializePayload(circular) ?? '{}')).toHaveProperty('_nonSerialisable');
  });
});
