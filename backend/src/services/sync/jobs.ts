import type { DataSource } from '../../config/env.js';
import type { MediaServerClient } from '../../integrations/media-server.js';
import type { SyncRepository } from '../../repositories/sync.repository.js';
import { nextLocalTime } from '../stats/local-time.js';
import type { StatsSettingsService } from '../stats/stats-settings.js';
import type { StatsUpdater } from '../stats/stats-updater.js';
import type { ActivityReconciler } from './activity-reconcile.js';
import type { MediaMergeService } from '../catalog/media-merge.js';
import type { CatalogSync } from './catalog-sync.js';
import type { JobDefinition } from './scheduler.js';
import { BACKUP_HOUR, nextBackupTime, type BackupSettingsService } from '../backups/backup-settings.js';
import type { BackupService } from '../backups/backup-service.js';

/** Clé de reprise : début de la dernière synchronisation du catalogue réussie (complète ou récente). */
export const CATALOG_LAST_SYNC_KEY = 'catalog.lastSyncAt';
/** Recouvrement pour la synchronisation récente (horloges, éléments modifiés pendant la synchronisation). */
const RECENT_OVERLAP_MS = 5 * 60_000;

/** Heure locale par défaut (fuseau des statistiques) de la reconstruction nocturne, modifiable dans les paramètres. */
export const STATS_REBUILD_HOUR = 4;

export const JOB_NAMES = ['catalog_full', 'catalog_recent', 'activity_reconcile', 'stats_rebuild', 'backup'] as const;
export type JobName = (typeof JOB_NAMES)[number];

export interface JobDependencies {
  dataSource: DataSource;
  getMediaServer: () => Promise<MediaServerClient>;
  catalogSync: CatalogSync;
  /** Rattachement des médias recréés par Jellyfin, après chaque synchronisation du catalogue. */
  mediaMerge: MediaMergeService;
  reconciler: ActivityReconciler;
  sync: SyncRepository;
  statsUpdater: StatsUpdater;
  statsSettings: StatsSettingsService;
  backups: BackupService;
  backupSettings: BackupSettingsService;
  now: () => Date;
}

export function createJobs(deps: JobDependencies): JobDefinition[] {
  const runCatalog = async (mode: 'full' | 'recent', signal: AbortSignal) => {
    const startedAt = deps.now();
    const last = await deps.sync.getState(CATALOG_LAST_SYNC_KEY);
    // Sans synchronisation complète préalable, la « récente » n'a pas de point de départ : on fait la complète.
    const effectiveMode = mode === 'recent' && typeof last !== 'string' ? 'full' : mode;
    const since = effectiveMode === 'recent' && typeof last === 'string' ? new Date(new Date(last).getTime() - RECENT_OVERLAP_MS) : undefined;
    const stats = await deps.catalogSync.run(await deps.getMediaServer(), effectiveMode, since, signal);
    await deps.sync.setState(CATALOG_LAST_SYNC_KEY, startedAt.toISOString());
    // Médias recréés (nouveaux identifiants) : lectures rattachées, statistiques recalculées aussitôt.
    const merged = await deps.mediaMerge.autoMerge();
    if (merged > 0) await deps.statsUpdater.refreshPending();
    return { ...stats, merged };
  };

  return [
    {
      name: 'catalog_full',
      label: 'Catalogue complet',
      defaultIntervalMinutes: 24 * 60,
      intervalBounds: { min: 60, max: 7 * 24 * 60 },
      run: ({ signal }) => runCatalog('full', signal),
    },
    {
      name: 'catalog_recent',
      label: 'Catalogue : nouveautés et modifications',
      defaultIntervalMinutes: 60,
      intervalBounds: { min: 5, max: 24 * 60 },
      run: ({ signal }) => runCatalog('recent', signal),
    },
    {
      name: 'activity_reconcile',
      label: "Rattrapage par le journal d'activité",
      defaultIntervalMinutes: 15,
      intervalBounds: { min: 5, max: 24 * 60 },
      run: async () =>
        deps.dataSource === 'demo'
          ? { skipped: "mode démonstration : pas de journal d'activité" }
          : deps.reconciler.run(await deps.getMediaServer()),
    },
    {
      name: 'stats_rebuild',
      label: 'Reconstruction des statistiques',
      defaultIntervalMinutes: 24 * 60,
      run: ({ signal }) => deps.statsUpdater.rebuildAll(signal),
      // Chaque nuit (4 h, heure locale, par défaut), et à la demande après un changement de paramètre.
      defaultDailyHour: STATS_REBUILD_HOUR,
      nextRunAt: async (after, dailyHour) => nextLocalTime(after, dailyHour ?? STATS_REBUILD_HOUR, (await deps.statsSettings.get()).timezone),
    },
    {
      name: 'backup',
      label: 'Sauvegarde de la base',
      defaultIntervalMinutes: 24 * 60,
      run: ({ signal }) => deps.backups.run(signal),
      // Chaque nuit, chaque lundi ou chaque 1er du mois (réglage des sauvegardes), à 3 h par défaut.
      defaultDailyHour: BACKUP_HOUR,
      nextRunAt: async (after, dailyHour) =>
        nextBackupTime(after, dailyHour ?? BACKUP_HOUR, (await deps.backupSettings.get()).frequency, (await deps.statsSettings.get()).timezone),
    },
  ];
}
