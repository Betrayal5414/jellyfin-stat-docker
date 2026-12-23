import { describe, expect, it } from 'vitest';
import {
  advance,
  openSession,
  resumeAfterGap,
  type AccountingEvent,
  type OpenSession,
} from '../../../src/services/sessions/session-accounting.js';

const T0 = Date.UTC(2026, 10, 23, 20, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const ticks = (seconds: number) => seconds * 10_000_000;

function ev(type: AccountingEvent['type'], seconds: number, positionSeconds: number | null, isPaused = false): AccountingEvent {
  return { type, occurredAt: at(seconds), positionTicks: positionSeconds === null ? null : ticks(positionSeconds), isPaused, playMethod: 'DirectPlay' };
}

function run(events: AccountingEvent[]) {
  const [first, ...rest] = events;
  if (!first) throw new Error('aucun événement');
  let session: OpenSession = openSession(1, 'js', 'item', first);
  let endReason = null;
  for (const event of rest) {
    const result = advance(session, event);
    session = result.session;
    endReason = result.endReason;
  }
  return { session, endReason };
}

describe('calcul du temps de session', () => {
  it('sépare le temps joué et le temps en pause, et suit les positions', () => {
    const { session, endReason } = run([
      ev('start', 0, 0),
      ev('pause', 60, 60, true),
      ev('resume', 120, 60),
      ev('progress', 150, 90),
      ev('stop', 180, 120),
    ]);
    expect(endReason).toBe('stopped');
    expect(session).toMatchObject({
      playDurationMs: 120_000,
      pauseDurationMs: 60_000,
      startPositionTicks: ticks(0),
      endPositionTicks: ticks(120),
      maxPositionTicks: ticks(120),
      startedAt: at(0),
      lastEventAt: at(180),
    });
  });

  it("calcule une lecture de 3 secondes comme n'importe quelle autre", () => {
    const { session, endReason } = run([ev('start', 0, 0), ev('stop', 3, 3)]);
    expect(endReason).toBe('stopped');
    expect(session.playDurationMs).toBe(3000);
  });

  it('retient la position maximale après un retour en arrière', () => {
    const { session } = run([ev('start', 0, 600), ev('progress', 30, 630), ev('progress', 60, 100), ev('stop', 70, 110)]);
    expect(session).toMatchObject({ startPositionTicks: ticks(600), endPositionTicks: ticks(110), maxPositionTicks: ticks(630) });
  });

  it('termine une session au changement de média', () => {
    expect(run([ev('start', 0, 0), ev('item_change', 1500, 1500)]).endReason).toBe('item_changed');
  });

  it('démarre en pause si la lecture commence en pause, et suit l état rapporté par la progression', () => {
    const { session } = run([ev('start', 0, 0, true), ev('stream_change', 10, 0, false), ev('stop', 20, 10)]);
    expect(session).toMatchObject({ pauseDurationMs: 10_000, playDurationMs: 10_000 });
  });

  it('ne compte jamais de durée négative pour un événement arrivé dans le désordre', () => {
    const { session } = run([ev('start', 10, 0), ev('progress', 5, 5), ev('stop', 20, 10)]);
    expect(session.playDurationMs).toBe(10_000);
    expect(session.lastEventAt).toEqual(at(20));
  });
});

describe('départ d’une reprise noté à 0 (Jellyfin for Android)', () => {
  it('retient le point de reprise envoyé juste après un démarrage en pause à 0', () => {
    const { session } = run([ev('start', 0, 0, true), ev('resume', 1.5, 1000), ev('progress', 31.5, 1030), ev('stop', 60, 1058)]);
    expect(session).toMatchObject({ startPositionTicks: ticks(1000), maxPositionTicks: ticks(1058), playDurationMs: 58_500, pauseDurationMs: 1_500 });
  });

  it('garde 0 pour un vrai début : la lecture repart de 0 (ou de 0,02 s)', () => {
    const { session } = run([ev('start', 0, 0, true), ev('resume', 1, 0.023), ev('progress', 31, 30)]);
    expect(session.startPositionTicks).toBe(0);
  });

  it('garde 0 quand l’utilisateur saute lui-même après avoir lancé la lecture', () => {
    const { session } = run([ev('start', 0, 0), ev('progress', 5, 600), ev('progress', 10, 605)]);
    expect(session.startPositionTicks).toBe(0);
  });

  it('garde 0 quand l’utilisateur saute après avoir joué depuis un démarrage en pause', () => {
    const { session } = run([ev('start', 0, 0, true), ev('resume', 1, 0), ev('progress', 6, 600)]);
    expect(session.startPositionTicks).toBe(0);
  });

  it('garde 0 si le saut arrive au-delà de 15 secondes', () => {
    const { session } = run([ev('start', 0, 0, true), ev('resume', 16, 1000)]);
    expect(session.startPositionTicks).toBe(0);
  });
});

describe('reprise après redémarrage du backend', () => {
  const before = (state: 'active' | 'paused', positionSeconds: number): OpenSession => ({
    ...openSession(1, 'js', 'item', ev('start', 0, 0)),
    state,
    lastEventAt: at(100),
    playDurationMs: 100_000,
    endPositionTicks: ticks(positionSeconds),
    maxPositionTicks: ticks(positionSeconds),
  });

  it("compte l'intervalle comme joué si la position a avancé d'autant", () => {
    const resumed = resumeAfterGap(before('active', 100), ev('start', 160, 158));
    expect(resumed).toMatchObject({ playDurationMs: 160_000, hasGap: false, state: 'active', endPositionTicks: ticks(158) });
  });

  it("ne compte pas l'intervalle et marque un trou si la position ne correspond pas", () => {
    const resumed = resumeAfterGap(before('active', 100), ev('start', 400, 120));
    expect(resumed).toMatchObject({ playDurationMs: 100_000, hasGap: true });
  });

  it("compte l'intervalle en pause si la lecture était et reste en pause", () => {
    const resumed = resumeAfterGap(before('paused', 100), ev('start', 400, 100, true));
    expect(resumed).toMatchObject({ pauseDurationMs: 300_000, playDurationMs: 100_000, hasGap: false, state: 'paused' });
  });

  it('marque un trou si la position est inconnue', () => {
    expect(resumeAfterGap(before('active', 100), ev('start', 160, null)).hasGap).toBe(true);
  });
});
