import type { UnwatchedMediaResponse } from '@contracts';
import type { UnwatchedMediaRepository, UnwatchedQuery } from '../../repositories/unwatched-media.repository.js';
import { toMediaRef } from '../stats/stats-query.service.js';
import type { StatsSettingsService } from '../stats/stats-settings.js';

export type UnwatchedRequest = Omit<UnwatchedQuery, 'watchedBefore' | 'addedBefore' | 'minPlayMs'> & {
  /** Plus vu depuis ce nombre de mois ; 0 : jamais regardé. */
  unwatchedMonths: number;
  /** Ajouté depuis plus de ce nombre de mois ; 0 : peu importe. */
  addedMonths: number;
};

/** Même heure, `months` mois plus tôt ; dernier jour du mois si le jour n'existe pas (31 août − 6 mois : 28 février). */
export function monthsBefore(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}

/** Page « Médias non regardés » : films et séries que personne ne regarde, avec la place occupée. */
export class UnwatchedMediaService {
  constructor(
    private readonly repository: UnwatchedMediaRepository,
    private readonly settings: StatsSettingsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(request: UnwatchedRequest): Promise<UnwatchedMediaResponse> {
    const { unwatchedMonths, addedMonths, ...rest } = request;
    const { minPlaySeconds } = await this.settings.get();
    const now = this.now();
    const { summary, rows } = await this.repository.list({
      ...rest,
      minPlayMs: minPlaySeconds * 1000,
      ...(unwatchedMonths > 0 ? { watchedBefore: monthsBefore(now, unwatchedMonths) } : {}),
      ...(addedMonths > 0 ? { addedBefore: monthsBefore(now, addedMonths) } : {}),
    });
    return {
      total: summary.movieCount + summary.seriesCount,
      summary,
      items: rows.map((row) => ({
        media: toMediaRef(row.media, row.media.id),
        libraryName: row.libraryName,
        seasonCount: row.seasonCount,
        sizeBytes: row.sizeBytes,
        dateCreated: row.dateCreated?.toISOString() ?? null,
        lastWatchedAt: row.lastWatchedAt?.toISOString() ?? null,
      })),
    };
  }
}
