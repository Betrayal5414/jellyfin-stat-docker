import type { PlaybackEventDto } from '@contracts';
import { buildEventRows, positionJumps, seekEvents, watchedParts } from './playback-analysis';

const T0 = Date.UTC(2026, 11, 1, 18, 44, 31);

/** Événement suivi en direct, `ms` après le départ, à `position` secondes dans le média. */
const at = (id: number, type: PlaybackEventDto['type'], ms: number, position: number | null, source: PlaybackEventDto['source'] = 'websocket'): PlaybackEventDto => ({
  id,
  type,
  source,
  occurredAt: new Date(T0 + ms).toISOString(),
  receivedAt: new Date(T0 + ms).toISOString(),
  sessionId: 9,
  jellyfinSessionId: 'jf-1',
  userId: null,
  itemId: null,
  deviceId: null,
  positionTicks: position === null ? null : Math.round(position * 10_000_000),
  isPaused: type === 'pause',
  playMethod: source === 'activity_log' ? null : 'DirectPlay',
  payload: null,
});

/** Récapitulatif sauté avec Wholphin (positions réelles) : micro-pauses pendant le déplacement. */
const recap = [
  at(1, 'start', 0, null, 'activity_log'),
  at(2, 'start', 5, null),
  at(3, 'pause', 1_900, 11.9),
  at(4, 'resume', 3_600, 61.9),
  at(5, 'pause', 4_300, 72.5),
  at(6, 'resume', 4_900, 72.5),
  at(7, 'pause', 7_700, 153.4),
  at(8, 'resume', 8_200, 153.4),
  at(9, 'progress', 38_200, 183.4),
  at(10, 'progress', 68_200, 213.4),
];

describe('analyse d’une lecture : avances rapides, retours en arrière, pauses', () => {
  it('repère les sauts d’après l’écart entre la position et le temps écoulé', () => {
    const jumps = positionJumps(recap);
    expect([...jumps.keys()]).toEqual([4, 5, 7]);
    expect(jumps.get(4)).toBeCloseTo(50, 1);
    // Rien n'avance pendant une pause ; une progression régulière n'est pas un saut.
    expect(jumps.has(6)).toBe(false);
    expect(jumps.has(9)).toBe(false);
  });

  it('reconnaît les micro-pauses d’un saut, mais pas une vraie pause courte', () => {
    expect([...seekEvents(recap).microPauses]).toEqual([3, 5, 7]);
    const realPause = [at(1, 'start', 0, 0), at(2, 'pause', 30_000, 30), at(3, 'resume', 32_000, 30), at(4, 'progress', 62_000, 60)];
    expect(seekEvents(realPause).microPauses.size).toBe(0);
  });

  it('réunit un saut sur une ligne, les progressions sur une autre ; démarrage et journal d’activité gardent la leur', () => {
    const rows = buildEventRows(recap);
    expect(rows.map((row) => (row.kind === 'event' ? `${row.event.source}:${row.event.type}` : `${row.kind}:${row.events.length}`))).toEqual([
      'activity_log:start',
      'websocket:start',
      'seek:6',
      'progress:2',
    ]);
    const seek = rows[2]!;
    expect(seek).toMatchObject({ kind: 'seek', direction: 'forward', fromTicks: 119_000_000, toTicks: 1_534_000_000 });
    expect(seek.kind === 'seek' && seek.amountMs).toBeCloseTo(138_000, -3);
  });

  it('reconnaît un retour en arrière', () => {
    const events = [at(1, 'start', 0, 600), at(2, 'progress', 30_000, 630), at(3, 'pause', 40_000, 640), at(4, 'resume', 41_000, 566), at(5, 'progress', 71_000, 596)];
    const seek = buildEventRows(events).find((row) => row.kind === 'seek');
    expect(seek).toMatchObject({ direction: 'back', fromTicks: 6_400_000_000, toTicks: 5_660_000_000, amountMs: 74_000 });
  });

  it('découpe le média en parties vues, sautées et revues', () => {
    const session = { startedAt: new Date(T0).toISOString(), startPositionTicks: 0, runtimeTicks: 30_515_200_000 };
    const parts = watchedParts(session, recap)!;
    // Une seule partie sautée, malgré les fractions de seconde lues entre deux bonds.
    expect(parts.skipped).toHaveLength(1);
    expect(parts.skipped[0]!.start).toBeCloseTo(1.9, 1);
    expect(parts.skipped[0]!.end).toBeCloseTo(153.4, 1);
    expect(parts.again).toEqual([]);

    const back = [at(1, 'start', 0, 600), at(2, 'progress', 30_000, 630), at(3, 'pause', 40_000, 640), at(4, 'resume', 41_000, 566), at(5, 'progress', 71_000, 596), at(6, 'progress', 101_000, 626), at(7, 'progress', 131_000, 656)];
    const rewound = watchedParts({ ...session, startPositionTicks: 6_000_000_000 }, back)!;
    expect(rewound.again).toHaveLength(1);
    expect(rewound.again[0]!.start).toBeCloseTo(600, 0);
    expect(rewound.again[0]!.end).toBeCloseTo(640, 0);
    expect(rewound.skipped).toEqual([]);
  });

  it('ne trouve rien sans position suivie en direct', () => {
    expect(watchedParts({ startedAt: new Date(T0).toISOString(), startPositionTicks: null, runtimeTicks: 1 }, [at(1, 'start', 0, null, 'activity_log')])).toBeNull();
  });
});
