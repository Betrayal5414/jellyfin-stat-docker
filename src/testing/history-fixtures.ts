import type { HistoryWatchDto, PlaybackSessionDto } from '@contracts';

const MINUTE = 60_000;
const MINUTE_TICKS = 600_000_000;

/** Données de test d'une session terminée (épisode en lecture directe), surchargeables. */
export function playbackSession(overrides: Partial<PlaybackSessionDto> = {}): PlaybackSessionDto {
  return {
    id: 9,
    source: 'websocket',
    state: 'ended',
    endReason: 'stopped',
    user: { id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null },
    item: { id: 'e1'.padEnd(32, '0'), name: 'Le froid', type: 'Episode', indexNumber: 2, parentIndexNumber: 1, deleted: false },
    series: { id: 'd1'.padEnd(32, '0'), name: 'Série' },
    seasonId: null,
    libraryId: null,
    device: { id: 'device-1', name: 'Salon' },
    client: 'Jellyfin Web',
    playMethod: 'DirectPlay',
    transcoding: null,
    startedAt: '2026-11-23T19:00:00.000Z',
    endedAt: '2026-11-23T19:45:00.000Z',
    lastEventAt: '2026-11-23T19:45:00.000Z',
    playDurationMs: 42 * MINUTE,
    pauseDurationMs: 3 * MINUTE,
    startPositionTicks: 0,
    endPositionTicks: 45 * MINUTE_TICKS,
    maxPositionTicks: 45 * MINUTE_TICKS,
    runtimeTicks: 50 * MINUTE_TICKS,
    isEstimated: false,
    hasGap: false,
    counted: true,
    hiddenAt: null,
    ...overrides,
  };
}

/** Visionnage de test regroupant les lectures données (même calcul que le backend). */
export function historyWatch(sessions: PlaybackSessionDto[], watchId: number | null = sessions.length > 1 ? 1 : null): HistoryWatchDto {
  return {
    key: watchId === null ? `s${sessions[0]!.id}` : `w${watchId}`,
    watchId,
    completed: watchId === null ? null : false,
    completion: null,
    completionEstimated: false,
    startedAt: sessions[0]!.startedAt,
    watchedAt: sessions[0]!.startedAt,
    playDurationMs: sessions.reduce((sum, session) => sum + session.playDurationMs, 0),
    sessions,
  };
}
