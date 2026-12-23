import type { StatsSettingsResponse, UpdateStatsSettingsResponse } from '@contracts';
import type { Request, Response } from 'express';
import type { Logger } from '../../lib/logger.js';
import type { StatWatchRepository } from '../../repositories/stat-watch.repository.js';
import { statsSettingsSchema, type StatsSettingsService, type VersionedStatsSettings } from '../../services/stats/stats-settings.js';
import type { JobScheduler } from '../../services/sync/scheduler.js';

const updateSchema = statsSettingsSchema.partial().strict();

/** Paramètres statistiques (`GET/PUT /settings/stats`) et état du calcul. */
export class StatsSettingsController {
  constructor(
    private readonly settings: StatsSettingsService,
    private readonly watches: StatWatchRepository,
    private readonly scheduler: JobScheduler,
    private readonly logger: Logger,
  ) {}

  get = async (_req: Request, res: Response): Promise<void> => {
    res.json(await this.describe(await this.settings.get()));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const parsed = updateSchema.parse(req.body ?? {});
    const input = Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined));
    const { settings, changed } = await this.settings.update(input);
    if (changed) {
      // Une reconstruction déjà en cours recommence d'elle-même avec la nouvelle version.
      this.scheduler.request('stats_rebuild', 'manual');
      this.logger.info({ ...settings }, 'paramètres statistiques modifiés : reconstruction demandée');
    }
    const body: UpdateStatsSettingsResponse = { ...(await this.describe(settings)), rebuildRequested: changed };
    res.json(body);
  };

  private async describe(settings: VersionedStatsSettings): Promise<StatsSettingsResponse> {
    const [counts, pendingSessionCount, jobs] = await Promise.all([
      this.watches.countWatches(settings.version),
      this.watches.countPendingSessions(),
      this.scheduler.getStatus(),
    ]);
    const job = jobs.find((entry) => entry.name === 'stats_rebuild');
    return {
      settings: {
        minPlaySeconds: settings.minPlaySeconds,
        completionPercent: settings.completionPercent,
        completionRemainingMinutes: settings.completionRemainingMinutes,
        resumeWindowHours: settings.resumeWindowHours,
        resumeMinPercent: settings.resumeMinPercent,
        resumeMaxDays: settings.resumeMaxDays,
        watchDate: settings.watchDate,
        timezone: settings.timezone,
        version: settings.version,
      },
      state: {
        watchCount: counts.total,
        outdatedCount: counts.outdated,
        pendingSessionCount,
        rebuildRunning: job?.running ?? false,
        rebuildQueued: job?.queued ?? false,
      },
    };
  }
}
