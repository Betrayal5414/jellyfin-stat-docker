import type { LiveSessionDto } from '@contracts';

const MINUTE_TICKS = 600_000_000;

/** Données de test d'une lecture en cours (épisode en lecture directe), surchargeables. */
export function liveSession(overrides: Partial<LiveSessionDto> = {}): LiveSessionDto {
  return {
    jellyfinSessionId: 'jf-session-1',
    sessionId: 42,
    state: 'playing',
    user: { id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null },
    item: {
      id: 'e1'.padEnd(32, '0'), name: 'Le froid', type: 'Episode', indexNumber: 1, parentIndexNumber: 1, productionYear: 2022,
      runtimeTicks: 60 * MINUTE_TICKS, primaryImageTag: 'episode-tag', primaryBlurhash: null,
    },
    series: { id: 'd1'.padEnd(32, '0'), name: 'Severance', primaryImageTag: 'series-tag', primaryBlurhash: null },
    device: { id: 'salon', name: 'Salon', client: 'Jellyfin Android TV', appVersion: '0.19.7' },
    positionTicks: 15 * MINUTE_TICKS,
    startedAt: '2026-11-24T20:00:00.000Z',
    playDurationMs: 17 * 60_000,
    playMethod: 'DirectPlay',
    streams: { video: '1080p H264 SDR', audio: 'Français - AC3 - 5.1', subtitle: null },
    transcoding: null,
    ...overrides,
  };
}
