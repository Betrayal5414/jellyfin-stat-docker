import { sql, type Insertable } from 'kysely';
import type { Db } from '../db/database.js';
import type { MediaItemsTable } from '../db/schema.js';
import type { MediaServerItem, MediaServerLibrary, MediaServerUser } from '../integrations/media-server.js';
import { serializePayload } from '../services/events/raw-event.js';

/**
 * Catalogue synchronisé depuis Jellyfin : utilisateurs, bibliothèques, médias, fichiers.
 *
 * - Mise à jour, jamais remplacement : les colonnes propres à l'application (première apparition,
 *   exclusion des statistiques…) ne sont pas touchées.
 * - Aucune suppression : un élément absent d'une synchronisation complète est archivé
 *   (`archived_at`). Repère utilisé : chaque élément vu reçoit `last_synced_at = date de la
 *   synchronisation` ; ceux restés plus anciens n'ont pas été vus.
 * - Une fiche minimale (`is_placeholder = 1`, créée par une lecture ou un import) devient une
 *   fiche complète dès qu'elle est synchronisée.
 */

const BATCH_SIZE = 200;

function chunks<T>(items: readonly T[], size = BATCH_SIZE): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

const text = (value: string | null, max: number) => (value === null ? null : value.slice(0, max));
const asciiOrNull = (value: string | null, max: number) =>
  value !== null && value.length <= max && /^[\x20-\x7e]*$/.test(value) ? value : null;
const unsignedOrNull = (value: number | null, max = Number.MAX_SAFE_INTEGER) =>
  value !== null && Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value) : null;

/** Valeur insérée, reprise en cas de doublon (`ON DUPLICATE KEY UPDATE col = VALUES(col)`). */
const inserted = <T>(column: string) => sql<T>`VALUES(${sql.ref(column)})`;

export class CatalogRepository {
  constructor(private readonly db: Db) {}

  async upsertUsers(users: readonly MediaServerUser[], syncedAt: Date): Promise<void> {
    for (const batch of chunks(users)) {
      await this.db
        .insertInto('users')
        .values(
          batch.map((user) => ({
            id: user.id,
            name: text(user.name, 255) || 'Utilisateur sans nom',
            primary_image_tag: asciiOrNull(user.primaryImageTag, 64),
            is_administrator: user.isAdministrator ? 1 : 0,
            last_login_at: user.lastLoginAt,
            last_activity_at: user.lastActivityAt,
            first_seen_at: syncedAt,
            last_synced_at: syncedAt,
          })),
        )
        .onDuplicateKeyUpdate({
          name: inserted('name'),
          primary_image_tag: inserted('primary_image_tag'),
          is_administrator: inserted('is_administrator'),
          last_login_at: inserted('last_login_at'),
          last_activity_at: inserted('last_activity_at'),
          last_synced_at: inserted('last_synced_at'),
          archived_at: null,
        })
        .execute();
    }
  }

  async upsertLibraries(libraries: readonly MediaServerLibrary[], syncedAt: Date): Promise<void> {
    for (const batch of chunks(libraries)) {
      await this.db
        .insertInto('libraries')
        .values(
          batch.map((library) => ({
            id: library.id,
            name: text(library.name, 255) || 'Bibliothèque sans nom',
            collection_type: text(library.collectionType, 50),
            primary_image_tag: asciiOrNull(library.primaryImageTag, 64),
            first_seen_at: syncedAt,
            last_synced_at: syncedAt,
          })),
        )
        .onDuplicateKeyUpdate({
          name: inserted('name'),
          collection_type: inserted('collection_type'),
          primary_image_tag: inserted('primary_image_tag'),
          last_synced_at: inserted('last_synced_at'),
          archived_at: null,
        })
        .execute();
    }
  }

  /**
   * Enregistre des médias d'une bibliothèque. Une série ou une saison référencée mais pas encore
   * connue est d'abord créée en fiche minimale (contraintes d'intégrité), puis complétée quand
   * elle est synchronisée à son tour.
   */
  async upsertItems(items: readonly MediaServerItem[], libraryId: string, syncedAt: Date): Promise<void> {
    if (items.length === 0) return;
    await this.ensureParents(items, libraryId, syncedAt);

    for (const batch of chunks(items)) {
      await this.db
        .insertInto('media_items')
        .values(batch.map((item) => toItemRow(item, libraryId, syncedAt)))
        .onDuplicateKeyUpdate({
          type: inserted('type'),
          library_id: inserted('library_id'),
          series_id: inserted('series_id'),
          season_id: inserted('season_id'),
          name: inserted('name'),
          sort_name: inserted('sort_name'),
          index_number: inserted('index_number'),
          parent_index_number: inserted('parent_index_number'),
          runtime_ticks: inserted('runtime_ticks'),
          production_year: inserted('production_year'),
          premiere_date: inserted('premiere_date'),
          end_date: inserted('end_date'),
          date_created: inserted('date_created'),
          community_rating: inserted('community_rating'),
          official_rating: inserted('official_rating'),
          status: inserted('status'),
          genres: inserted('genres'),
          image_tags: inserted('image_tags'),
          primary_blurhash: inserted('primary_blurhash'),
          imdb_id: inserted('imdb_id'),
          tmdb_id: inserted('tmdb_id'),
          tvdb_id: inserted('tvdb_id'),
          is_placeholder: 0,
          archived_at: null,
          last_synced_at: inserted('last_synced_at'),
        })
        .execute();

      const files = batch.filter((item) => item.file !== null);
      if (files.length === 0) continue;
      await this.db
        .insertInto('media_files')
        .values(
          files.map((item) => ({
            item_id: item.id,
            path: item.file?.path ?? null,
            size_bytes: unsignedOrNull(item.file?.sizeBytes ?? null),
            bitrate: unsignedOrNull(item.file?.bitrate ?? null),
            container: text(item.file?.container ?? null, 50),
            media_streams: serializePayload(item.file?.mediaStreams ?? []),
            last_synced_at: syncedAt,
          })),
        )
        .onDuplicateKeyUpdate({
          path: inserted('path'),
          size_bytes: inserted('size_bytes'),
          bitrate: inserted('bitrate'),
          container: inserted('container'),
          media_streams: inserted('media_streams'),
          last_synced_at: inserted('last_synced_at'),
        })
        .execute();
    }
  }

  private async ensureParents(items: readonly MediaServerItem[], libraryId: string, syncedAt: Date): Promise<void> {
    const inBatch = new Set(items.map((item) => item.id));
    const stub = { library_id: libraryId, is_placeholder: 1, first_seen_at: syncedAt, last_synced_at: syncedAt };
    const series = new Map<string, string>();
    const seasons = new Map<string, MediaServerItem>();
    for (const item of items) {
      if (item.seriesId && !inBatch.has(item.seriesId)) series.set(item.seriesId, item.seriesName ?? 'Série');
      if (item.type === 'Episode' && item.seasonId && !inBatch.has(item.seasonId)) seasons.set(item.seasonId, item);
    }
    for (const [id, name] of series) {
      await this.db
        .insertInto('media_items')
        .values({ id, type: 'Series', name: text(name, 500) ?? 'Série', ...stub })
        .onDuplicateKeyUpdate({ id: sql`id` })
        .execute();
    }
    for (const [id, episode] of seasons) {
      await this.db
        .insertInto('media_items')
        .values({
          id,
          type: 'Season',
          series_id: episode.seriesId,
          name: text(episode.seasonName, 500) ?? 'Saison',
          index_number: episode.parentIndexNumber,
          ...stub,
        })
        .onDuplicateKeyUpdate({ id: sql`id` })
        .execute();
    }
  }

  /** Archive les éléments non vus depuis `syncedAt`. Renvoie le nombre d'éléments archivés. */
  async archiveUsersNotSyncedSince(syncedAt: Date): Promise<number> {
    const result = await this.db
      .updateTable('users')
      .set({ archived_at: syncedAt })
      .where('last_synced_at', '<', syncedAt)
      .where('archived_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  async archiveLibrariesNotSyncedSince(syncedAt: Date): Promise<number> {
    const result = await this.db
      .updateTable('libraries')
      .set({ archived_at: syncedAt })
      .where('last_synced_at', '<', syncedAt)
      .where('archived_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  /** Médias d'une bibliothèque absents de sa synchronisation complète (les fiches minimales sont exclues). */
  async archiveItemsNotSyncedSince(libraryId: string, syncedAt: Date): Promise<number> {
    const result = await this.db
      .updateTable('media_items')
      .set({ archived_at: syncedAt })
      .where('library_id', '=', libraryId)
      .where('last_synced_at', '<', syncedAt)
      .where('archived_at', 'is', null)
      .where('is_placeholder', '=', 0)
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  /** Renseigne la bibliothèque des sessions dont le média est désormais rattaché à une bibliothèque. */
  async fillSessionLibraries(): Promise<number> {
    const result = await sql`
      UPDATE playback_sessions ps
      INNER JOIN media_items mi ON mi.id = ps.item_id
      SET ps.library_id = mi.library_id
      WHERE ps.library_id IS NULL AND mi.library_id IS NOT NULL
    `.execute(this.db);
    return Number(result.numAffectedRows ?? 0n);
  }

  async countPlaceholders(): Promise<number> {
    const row = await this.db
      .selectFrom('media_items')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('is_placeholder', '=', 1)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }
}

function toItemRow(item: MediaServerItem, libraryId: string, syncedAt: Date): Insertable<MediaItemsTable> {
  return {
    id: item.id,
    type: item.type,
    library_id: libraryId,
    series_id: item.type === 'Series' ? null : item.seriesId,
    season_id: item.type === 'Episode' ? item.seasonId : null,
    name: text(item.name, 500) || 'Sans titre',
    sort_name: text(item.sortName, 500),
    index_number: item.indexNumber,
    parent_index_number: item.parentIndexNumber,
    runtime_ticks: unsignedOrNull(item.runtimeTicks),
    production_year: unsignedOrNull(item.productionYear, 65_535),
    premiere_date: item.premiereDate,
    end_date: item.endDate,
    date_created: item.dateCreated,
    community_rating: item.communityRating !== null && Math.abs(item.communityRating) < 1000 ? item.communityRating : null,
    official_rating: text(item.officialRating, 50),
    status: text(item.status, 50),
    genres: serializePayload(item.genres),
    image_tags: serializePayload({ ...item.imageTags, ...(item.backdropImageTags.length > 0 ? { Backdrop: item.backdropImageTags } : {}) }),
    primary_blurhash: asciiOrNull(item.primaryBlurhash, 512),
    imdb_id: item.providerIds.imdb,
    tmdb_id: item.providerIds.tmdb,
    tvdb_id: item.providerIds.tvdb,
    is_placeholder: 0,
    first_seen_at: syncedAt,
    last_synced_at: syncedAt,
  };
}
