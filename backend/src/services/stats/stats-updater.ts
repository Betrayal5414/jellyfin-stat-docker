import type { Logger } from '../../lib/logger.js';
import type { StatWatchRepository, WatchPair } from '../../repositories/stat-watch.repository.js';
import type { StatsSettingsService } from './stats-settings.js';
import { buildWatches, type ComputedWatch } from './watch-builder.js';

/**
 * Tenue à jour de `stat_watches` :
 * - **actualisation** (chaque minute) : les sessions terminées pas encore rattachées à un visionnage,
 *   quelle que soit leur provenance (direct, rattrapage, import), sont prises en compte en recalculant
 *   seulement les couples utilisateur × média concernés ;
 * - **reconstruction complète** (tâche `stats_rebuild`) : chaque nuit et après un changement de paramètre.
 * Les deux opérations ne s'exécutent jamais en même temps (file unique).
 */

export interface RefreshResult {
  pairs: number;
  watches: number;
}

export interface RebuildResult {
  settingsVersion: number;
  sessions: number;
  watches: number;
  counted: number;
  completed: number;
  durationMs: number;
}

export interface StatsUpdaterOptions {
  /** Intervalle de l'actualisation incrémentale. */
  refreshIntervalMs: number;
  /** Nombre maximal de couples recalculés par transaction. */
  pairsPerBatch: number;
}

export const DEFAULT_STATS_UPDATER_OPTIONS: Readonly<StatsUpdaterOptions> = { refreshIntervalMs: 60_000, pairsPerBatch: 200 };

export interface StatsUpdaterDependencies {
  repository: StatWatchRepository;
  settings: StatsSettingsService;
  logger: Logger;
  /** Demande une reconstruction complète (par le planificateur, pour qu'elle soit tracée). */
  requestRebuild: () => void;
  now?: () => number;
  options?: Partial<StatsUpdaterOptions>;
}

export class StatsUpdater {
  private readonly options: StatsUpdaterOptions;
  private readonly now: () => number;
  private queue: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  private refreshing = false;

  constructor(private readonly deps: StatsUpdaterDependencies) {
    this.options = { ...DEFAULT_STATS_UPDATER_OPTIONS, ...deps.options };
    this.now = deps.now ?? Date.now;
  }

  /** L'actualisation périodique tourne. */
  get isStarted(): boolean {
    return this.timer !== null;
  }

  /**
   * Démarre l'actualisation périodique. Si des visionnages ont été calculés avec d'anciens paramètres
   * (arrêt avant la fin d'une reconstruction), une reconstruction est demandée.
   */
  async start(): Promise<void> {
    if (this.timer) return;
    const { version } = await this.deps.settings.get();
    const { outdated } = await this.deps.repository.countWatches(version);
    if (outdated > 0) {
      this.deps.logger.info({ outdated }, 'visionnages calculés avec d’anciens paramètres : reconstruction demandée');
      this.deps.requestRebuild();
    }
    this.timer = setInterval(() => void this.tick(), this.options.refreshIntervalMs);
  }

  /** Arrête l'actualisation et attend la fin de l'opération en cours. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.queue.catch(() => undefined);
  }

  /** Prend en compte les sessions terminées non encore rattachées à un visionnage. */
  refreshPending(): Promise<RefreshResult> {
    return this.exclusive(async () => {
      const { version, ...settings } = await this.deps.settings.get();
      const compute = (sessions: Parameters<typeof buildWatches>[0]) => buildWatches(sessions, settings);
      let pairs = 0;
      let watches = 0;
      // Par lots : un couple traité n'a plus de session en attente, la boucle se termine donc toujours.
      for (;;) {
        const batch = await this.deps.repository.findPendingPairs(this.options.pairsPerBatch);
        if (batch.length === 0) break;
        const written = await this.deps.repository.replacePairs(batch, compute, version);
        pairs += batch.length;
        watches += written.length;
        if (batch.length < this.options.pairsPerBatch) break;
      }
      if (pairs > 0) this.deps.logger.debug({ pairs, watches }, 'statistiques actualisées');
      return { pairs, watches };
    });
  }

  /**
   * Recalcule les visionnages des couples donnés (lecture masquée ou rendue visible). Les sessions
   * de ces couples qui ne sont plus retenues sortent de leur visionnage.
   */
  refreshPairs(pairs: readonly WatchPair[]): Promise<RefreshResult> {
    return this.exclusive(async () => {
      const { version, ...settings } = await this.deps.settings.get();
      const written = await this.deps.repository.replacePairs(pairs, (sessions) => buildWatches(sessions, settings), version);
      return { pairs: pairs.length, watches: written.length };
    });
  }

  /**
   * Reconstruit tous les visionnages avec les paramètres en vigueur (tâche `stats_rebuild`).
   * Si les paramètres changent pendant la reconstruction, elle recommence avec les nouveaux
   * (au plus 3 fois ; au-delà, la prochaine reconstruction s'en chargera).
   */
  rebuildAll(signal?: AbortSignal): Promise<RebuildResult> {
    return this.exclusive(async () => {
      const startedAt = this.now();
      let version = 0;
      let sessionCount = 0;
      let watches: ComputedWatch[] = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const { version: current, ...settings } = await this.deps.settings.get();
        if (current === version) break;
        version = current;
        watches = await this.deps.repository.replaceAll(
          (sessions) => {
            sessionCount = sessions.length;
            return buildWatches(sessions, settings);
          },
          version,
          () => signal?.aborted === true,
        );
      }
      const result: RebuildResult = {
        settingsVersion: version,
        sessions: sessionCount,
        watches: watches.length,
        counted: watches.filter((watch) => watch.isCounted).length,
        completed: watches.filter((watch) => watch.isCounted && watch.isCompleted).length,
        durationMs: this.now() - startedAt,
      };
      this.deps.logger.info(result, 'statistiques reconstruites');
      return result;
    });
  }

  private async tick(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      await this.refreshPending();
    } catch (error) {
      this.deps.logger.error({ err: error }, 'actualisation des statistiques impossible');
    } finally {
      this.refreshing = false;
    }
  }

  /** Exécute les opérations l'une après l'autre, dans l'ordre des demandes. */
  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation, operation);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
