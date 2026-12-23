import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../../src/lib/logger.js';
import type { StatWatchRepository, WatchPair } from '../../../src/repositories/stat-watch.repository.js';
import { DEFAULT_STATS_SETTINGS, type StatsSettingsService } from '../../../src/services/stats/stats-settings.js';
import { StatsUpdater } from '../../../src/services/stats/stats-updater.js';

/**
 * Démarrage, actualisation périodique et arrêt de la tenue à jour des statistiques (phase 22). Le calcul
 * lui-même est vérifié par les tests d'intégration sur MariaDB ; ici, le dépôt est simulé.
 */

const logger = createLogger({ level: 'silent', appEnv: 'test' });
const PAIR: WatchPair = { userId: 'u1', itemId: 'm1' };

function build(options: { outdated?: number; pending?: WatchPair[][]; failRefresh?: boolean } = {}) {
  const batches = [...(options.pending ?? [])];
  const repository = {
    countWatches: vi.fn(async () => ({ total: 10, outdated: options.outdated ?? 0 })),
    findPendingPairs: vi.fn(async () => {
      if (options.failRefresh) throw new Error('base injoignable');
      return batches.shift() ?? [];
    }),
    replacePairs: vi.fn(async (pairs: readonly WatchPair[]) => pairs.map(() => ({}))),
  };
  const settings = { get: vi.fn(async () => ({ ...DEFAULT_STATS_SETTINGS, version: 3 })) };
  const requestRebuild = vi.fn();
  const errors: unknown[] = [];
  const updater = new StatsUpdater({
    repository: repository as unknown as StatWatchRepository,
    settings: settings as unknown as StatsSettingsService,
    logger: { ...logger, error: (...args: unknown[]) => errors.push(args), info: () => undefined, debug: () => undefined } as unknown as typeof logger,
    requestRebuild,
    options: { refreshIntervalMs: 1_000, pairsPerBatch: 2 },
  });
  return { updater, repository, requestRebuild, errors };
}

afterEach(() => vi.useRealTimers());

describe('tenue à jour des statistiques', () => {
  it('demande une reconstruction au démarrage si des visionnages ont été calculés avec d’anciens paramètres', async () => {
    const { updater, repository, requestRebuild } = build({ outdated: 4 });
    await updater.start();
    expect(repository.countWatches).toHaveBeenCalledWith(3);
    expect(requestRebuild).toHaveBeenCalledOnce();
    await updater.stop();
  });

  it('ne demande rien au démarrage si tout est à jour, et un second démarrage est sans effet', async () => {
    const { updater, repository, requestRebuild } = build();
    await updater.start();
    await updater.start();
    expect(requestRebuild).not.toHaveBeenCalled();
    expect(repository.countWatches).toHaveBeenCalledOnce();
    await updater.stop();
  });

  it('prend en compte les sessions en attente à chaque intervalle, par lots, jusqu’à épuisement', async () => {
    vi.useFakeTimers();
    const { updater, repository } = build({ pending: [[PAIR, PAIR], [PAIR]] });
    await updater.start();
    await vi.advanceTimersByTimeAsync(1_000);
    // Lot plein (2), puis lot partiel (1) : la boucle s'arrête sans redemander.
    expect(repository.replacePairs).toHaveBeenCalledTimes(2);
    expect(repository.findPendingPairs).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(repository.findPendingPairs).toHaveBeenCalledTimes(3);
    await updater.stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(repository.findPendingPairs).toHaveBeenCalledTimes(3);
  });

  it('journalise un échec de l’actualisation périodique sans s’arrêter', async () => {
    vi.useFakeTimers();
    const { updater, errors, repository } = build({ failRefresh: true });
    await updater.start();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(errors).toHaveLength(2);
    expect(repository.findPendingPairs).toHaveBeenCalledTimes(2);
    await updater.stop();
  });
});
