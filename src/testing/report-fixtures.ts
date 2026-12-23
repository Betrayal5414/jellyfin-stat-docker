import type { CompareResponse, HeatmapResponse, StatsOverviewResponse, TimeseriesResponse } from '@contracts';
import type { ReportFilters } from '../app/interfaces/report-filters';

const MINUTE = 60_000;
const period = { from: '2026-11-01', to: '2026-11-30', since: null, timezone: 'Europe/Paris' };

export const reportFilters = (overrides: Partial<ReportFilters> = {}): ReportFilters => ({
  period: { from: '2026-11-01', to: '2026-11-30' }, libraryId: null, userId: null, mediaType: null, ...overrides,
});

export const overview: StatsOverviewResponse = {
  period,
  totals: { watchCount: 10, totalPlayMs: 600 * MINUTE, completedCount: 6, userCount: 3, itemCount: 8, firstWatchedAt: '2026-09-15T18:00:00.000Z', lastWatchedAt: '2026-11-23T21:00:00.000Z' },
  byMediaType: [
    { mediaType: 'Episode', watchCount: 7, totalPlayMs: 300 * MINUTE },
    { mediaType: 'Movie', watchCount: 3, totalPlayMs: 300 * MINUTE },
  ],
  byLibrary: [
    { libraryId: 'a1'.padEnd(32, '0'), name: 'Séries', watchCount: 7, totalPlayMs: 300 * MINUTE },
    { libraryId: 'a2'.padEnd(32, '0'), name: 'Films', watchCount: 3, totalPlayMs: 300 * MINUTE },
  ],
};

export const timeseries = (periods: string[], counts: number[], groupBy: TimeseriesResponse['groupBy'] = 'mediaType'): TimeseriesResponse => ({
  period, granularity: 'day', groupBy, periods,
  series: [{ key: groupBy === 'none' ? 'all' : 'Episode', label: 'Séries', values: counts.map((watchCount) => ({ watchCount, totalPlayMs: watchCount * 45 * MINUTE })) }],
});

export const compare: CompareResponse = {
  current: { period: { from: '2026-11-01', to: '2026-11-30', since: null, timezone: 'Europe/Paris' }, totals: { ...overview.totals } },
  previous: { period: { from: '2026-10-02', to: '2026-10-31', since: null, timezone: 'Europe/Paris' }, totals: { ...overview.totals, watchCount: 8, totalPlayMs: 480 * MINUTE, completedCount: 6, userCount: 3 } },
  change: { watchCount: 25, totalPlayMs: 25, userCount: 0, completedCount: 0 },
};

/** Carte de chaleur : 2 visionnages le samedi à 21 h, 1 le lundi à 8 h. */
export const heatmap: HeatmapResponse = {
  period,
  cells: Array.from({ length: 168 }, (_, index) => {
    const dow = Math.floor(index / 24) + 1;
    const hour = index % 24;
    const watchCount = dow === 6 && hour === 21 ? 2 : dow === 1 && hour === 8 ? 1 : 0;
    return { dow, hour, watchCount, totalPlayMs: watchCount * 60 * MINUTE };
  }),
};
