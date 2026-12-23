import type { MediaItemKind, MediaServerClient } from '../../integrations/media-server.js';
import type { Logger } from '../../lib/logger.js';
import type { CatalogRepository } from '../../repositories/catalog.repository.js';

/**
 * Synchronisation du catalogue Jellyfin.
 *
 * - `full` : tout le catalogue ; ce qui n'a pas été vu est archivé (jamais supprimé).
 * - `recent` : uniquement ce qui a été créé ou modifié depuis une date (`MinDateLastSaved`) ;
 *   rien n'est archivé.
 * Ordre par bibliothèque : séries, saisons, épisodes, films. Les parents sont ainsi connus avant
 * leurs enfants (une fiche minimale est créée si un parent manque malgré tout).
 * Audio hors périmètre (décision D7) : les bibliothèques sans films ni séries ne sont pas parcourues.
 */

/** Copie côté interface : `displayedLibraries` (`src/app/features/libraries/library-format.ts`), à garder alignée. */
export const SKIPPED_COLLECTION_TYPES: ReadonlySet<string> = new Set([
  'music',
  'musicvideos',
  'books',
  'photos',
  'playlists',
  'boxsets',
  'livetv',
  'trailers',
]);

const TYPE_ORDER: readonly MediaItemKind[] = ['Series', 'Season', 'Episode', 'Movie'];

export interface CatalogSyncStats {
  mode: 'full' | 'recent';
  since: string | null;
  users: number;
  libraries: number;
  librariesSkipped: number;
  items: Record<MediaItemKind, number>;
  archived: { users: number; libraries: number; items: number };
  placeholdersCompleted: number;
  sessionsLibraryFilled: number;
}

export class SyncAbortedError extends Error {
  constructor() {
    super('Synchronisation interrompue (arrêt du backend).');
    this.name = 'SyncAbortedError';
  }
}

export class CatalogSync {
  constructor(
    private readonly catalog: CatalogRepository,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
    private readonly pageSize = 200,
  ) {}

  async run(client: MediaServerClient, mode: 'full' | 'recent', since?: Date, signal?: AbortSignal): Promise<CatalogSyncStats> {
    const syncedAt = this.now();
    const placeholdersBefore = await this.catalog.countPlaceholders();
    const stats: CatalogSyncStats = {
      mode,
      since: since?.toISOString() ?? null,
      users: 0,
      libraries: 0,
      librariesSkipped: 0,
      items: { Series: 0, Season: 0, Episode: 0, Movie: 0 },
      archived: { users: 0, libraries: 0, items: 0 },
      placeholdersCompleted: 0,
      sessionsLibraryFilled: 0,
    };

    const users = await client.getUsers();
    await this.catalog.upsertUsers(users, syncedAt);
    stats.users = users.length;

    const libraries = await client.getLibraries();
    await this.catalog.upsertLibraries(libraries, syncedAt);
    stats.libraries = libraries.length;

    for (const library of libraries) {
      if (library.collectionType && SKIPPED_COLLECTION_TYPES.has(library.collectionType)) {
        stats.librariesSkipped += 1;
        continue;
      }
      for (const type of TYPE_ORDER) {
        let startIndex = 0;
        for (;;) {
          if (signal?.aborted) throw new SyncAbortedError();
          const page = await client.getItems({
            libraryId: library.id,
            types: [type],
            startIndex,
            limit: this.pageSize,
            ...(mode === 'recent' && since ? { minDateLastSaved: since } : {}),
          });
          await this.catalog.upsertItems(page.items, library.id, syncedAt);
          stats.items[type] += page.items.length;
          startIndex += this.pageSize;
          if (startIndex >= page.totalRecordCount) break;
        }
      }
      if (mode === 'full') {
        stats.archived.items += await this.catalog.archiveItemsNotSyncedSince(library.id, syncedAt);
      }
    }

    if (mode === 'full') {
      stats.archived.users = await this.catalog.archiveUsersNotSyncedSince(syncedAt);
      stats.archived.libraries = await this.catalog.archiveLibrariesNotSyncedSince(syncedAt);
    }
    stats.placeholdersCompleted = Math.max(0, placeholdersBefore - (await this.catalog.countPlaceholders()));
    stats.sessionsLibraryFilled = await this.catalog.fillSessionLibraries();
    this.logger.info({ stats }, `synchronisation du catalogue (${mode}) terminée`);
    return stats;
  }
}
