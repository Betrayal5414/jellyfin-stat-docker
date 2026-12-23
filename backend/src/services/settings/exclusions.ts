import type { Logger } from '../../lib/logger.js';
import type { ExclusionLibraryRow, ExclusionRepository, ExclusionUserRow } from '../../repositories/exclusion.repository.js';
import { SKIPPED_COLLECTION_TYPES } from '../sync/catalog-sync.js';
import type { StatsSettingsService } from '../stats/stats-settings.js';

export interface ExclusionsState {
  users: ExclusionUserRow[];
  libraries: (ExclusionLibraryRow & { supported: boolean })[];
}

export type ExclusionsUpdateOutcome =
  | { ok: true; state: ExclusionsState; changed: boolean }
  | { ok: false; unknownUserIds: string[]; unknownLibraryIds: string[] };

/**
 * Exclusions des statistiques (utilisateurs exclus, bibliothèques non suivies).
 * Un changement augmente la version des paramètres statistiques et demande une reconstruction
 * complète : une reconstruction déjà en cours recommence avec les nouvelles exclusions, et un
 * arrêt du backend avant la fin est rattrapé au démarrage (visionnages d'une version antérieure).
 * Les sessions et les événements ne sont jamais modifiés.
 */
export class ExclusionsService {
  constructor(
    private readonly repository: ExclusionRepository,
    private readonly statsSettings: StatsSettingsService,
    private readonly requestRebuild: () => void,
    private readonly logger: Logger,
  ) {}

  async get(): Promise<ExclusionsState> {
    const { users, libraries } = await this.repository.list();
    return {
      users,
      libraries: libraries.map((library) => ({
        ...library,
        // Bibliothèques jamais parcourues par la synchronisation (audio, livres, listes de lecture…).
        supported: library.collectionType === null || !SKIPPED_COLLECTION_TYPES.has(library.collectionType),
      })),
    };
  }

  async update(excludedUserIds: readonly string[], untrackedLibraryIds: readonly string[]): Promise<ExclusionsUpdateOutcome> {
    const current = await this.repository.list();
    const userIds = new Set(current.users.map((user) => user.id));
    const libraryIds = new Set(current.libraries.map((library) => library.id));
    const unknownUserIds = excludedUserIds.filter((id) => !userIds.has(id));
    const unknownLibraryIds = untrackedLibraryIds.filter((id) => !libraryIds.has(id));
    if (unknownUserIds.length > 0 || unknownLibraryIds.length > 0) return { ok: false, unknownUserIds, unknownLibraryIds };

    const changed = (await this.repository.replace(excludedUserIds, untrackedLibraryIds)) > 0;
    if (changed) {
      const { version } = await this.statsSettings.bumpVersion();
      this.requestRebuild();
      this.logger.info(
        { excludedUsers: excludedUserIds.length, untrackedLibraries: untrackedLibraryIds.length, settingsVersion: version },
        'exclusions modifiées : reconstruction des statistiques demandée',
      );
    }
    return { ok: true, state: await this.get(), changed };
  }
}
