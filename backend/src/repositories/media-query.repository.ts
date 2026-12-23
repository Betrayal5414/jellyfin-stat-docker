import { sql } from 'kysely';
import type { Db } from '../db/database.js';

export interface RecentlyAddedQuery {
  limit: number;
  type?: 'Movie' | 'Episode';
  libraryId?: string;
}

export interface RecentlyAddedRow {
  id: string;
  type: 'Movie' | 'Episode';
  name: string;
  indexNumber: number | null;
  parentIndexNumber: number | null;
  productionYear: number | null;
  dateCreated: Date;
  libraryId: string | null;
  imageTags: string | null;
  primaryBlurhash: string | null;
  series: { id: string; name: string; imageTags: string | null; primaryBlurhash: string | null } | null;
}

/** Lectures du catalogue synchronisé (médias), pour l'interface. */
export class MediaQueryRepository {
  constructor(private readonly db: Db) {}

  /**
   * Films et épisodes récemment ajoutés à Jellyfin (date d'ajout du catalogue), hors médias
   * archivés ou connus seulement par l'historique, dans les bibliothèques suivies.
   */
  async recentlyAdded(query: RecentlyAddedQuery): Promise<RecentlyAddedRow[]> {
    let builder = this.db
      .selectFrom('media_items as i')
      .innerJoin('libraries as l', 'l.id', 'i.library_id')
      .leftJoin('media_items as s', 's.id', 'i.series_id')
      .select([
        'i.id', 'i.type', 'i.name', 'i.index_number', 'i.parent_index_number', 'i.production_year', 'i.date_created',
        'i.library_id', 'i.image_tags', 'i.primary_blurhash',
        's.id as series_id', 's.name as series_name', 's.image_tags as series_image_tags', 's.primary_blurhash as series_blurhash',
      ])
      .where('i.type', 'in', query.type ? [query.type] : ['Movie', 'Episode'])
      .where('i.archived_at', 'is', null)
      .where('i.is_placeholder', '=', 0)
      .where('i.date_created', 'is not', null)
      .where('l.is_tracked', '=', 1)
      .orderBy('i.date_created', 'desc')
      .orderBy('i.id', 'desc')
      .limit(query.limit);
    if (query.libraryId !== undefined) builder = builder.where('i.library_id', '=', query.libraryId);
    const rows = await builder.execute();
    return rows.map((row) => ({
      id: row.id,
      type: row.type as 'Movie' | 'Episode',
      name: row.name,
      indexNumber: row.index_number,
      parentIndexNumber: row.parent_index_number,
      productionYear: row.production_year,
      dateCreated: row.date_created as Date,
      libraryId: row.library_id,
      imageTags: row.image_tags,
      primaryBlurhash: row.primary_blurhash,
      series:
        row.series_id === null
          ? null
          : { id: row.series_id, name: row.series_name ?? '', imageTags: row.series_image_tags, primaryBlurhash: row.series_blurhash },
    }));
  }

  /** Fiche d'un média : informations du catalogue, bibliothèque, série, fichier ; `null` s'il est inconnu. */
  async itemDetail(id: string): Promise<ItemDetailRow | null> {
    const row = await this.db
      .selectFrom('media_items as i')
      .leftJoin('libraries as l', 'l.id', 'i.library_id')
      .leftJoin('media_items as s', 's.id', 'i.series_id')
      .leftJoin('media_files as f', 'f.item_id', 'i.id')
      .leftJoin('media_items as r', 'r.id', 'i.replaced_by')
      .select([
        'i.id', 'i.type', 'i.runtime_ticks', 'i.premiere_date', 'i.end_date', 'i.date_created', 'i.community_rating', 'i.official_rating',
        'i.status', 'i.genres', 'i.image_tags',
        'l.id as library_id', 'l.name as library_name', 's.id as series_id', 's.name as series_name',
        'f.item_id as file_item', 'f.path', 'f.size_bytes', 'f.bitrate', 'f.container', 'f.media_streams',
        'r.id as replaced_id', 'r.name as replaced_name', 'r.type as replaced_type', 'r.series_id as replaced_series_id',
      ])
      .where('i.id', '=', id)
      .executeTakeFirst();
    if (!row) return null;
    return {
      id: row.id,
      type: row.type,
      runtimeTicks: row.runtime_ticks === null ? null : Number(row.runtime_ticks),
      premiereDate: row.premiere_date,
      endDate: row.end_date,
      dateCreated: row.date_created,
      communityRating: row.community_rating === null ? null : Number(row.community_rating),
      officialRating: row.official_rating,
      status: row.status,
      genres: row.genres,
      imageTags: row.image_tags,
      library: row.library_id === null ? null : { id: row.library_id, name: row.library_name ?? '' },
      series: row.series_id === null ? null : { id: row.series_id, name: row.series_name ?? '' },
      replacedBy:
        row.replaced_id === null ? null : { id: row.replaced_id, name: row.replaced_name ?? '', type: row.replaced_type ?? '', seriesId: row.replaced_series_id },
      file:
        row.file_item === null
          ? null
          : {
              path: row.path,
              sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
              bitrate: row.bitrate === null ? null : Number(row.bitrate),
              container: row.container,
              mediaStreams: row.media_streams,
            },
    };
  }

  /** Contenu non archivé d'une série ou d'une saison : saisons, épisodes et taille de leurs fichiers. */
  async containerContent(id: string, type: 'Series' | 'Season'): Promise<{ seasonCount: number; episodeCount: number; sizeBytes: number }> {
    const parent = type === 'Series' ? 'i.series_id' : 'i.season_id';
    const row = await this.db
      .selectFrom('media_items as i')
      .leftJoin('media_files as f', 'f.item_id', 'i.id')
      .select([
        sql<number>`COUNT(DISTINCT CASE WHEN i.type = 'Season' THEN i.id END)`.as('seasons'),
        sql<number>`COUNT(DISTINCT CASE WHEN i.type = 'Episode' THEN i.id END)`.as('episodes'),
        sql<number>`COALESCE(SUM(CASE WHEN i.type = 'Episode' THEN f.size_bytes END), 0)`.as('size_bytes'),
      ])
      .where(parent, '=', id)
      .where('i.archived_at', 'is', null)
      .where('i.is_placeholder', '=', 0)
      .executeTakeFirstOrThrow();
    return { seasonCount: Number(row.seasons ?? 0), episodeCount: Number(row.episodes ?? 0), sizeBytes: Number(row.size_bytes ?? 0) };
  }
}

export interface ItemDetailRow {
  id: string;
  type: string;
  runtimeTicks: number | null;
  premiereDate: Date | null;
  endDate: Date | null;
  dateCreated: Date | null;
  communityRating: number | null;
  officialRating: string | null;
  status: string | null;
  genres: string | null;
  imageTags: string | null;
  library: { id: string; name: string } | null;
  series: { id: string; name: string } | null;
  replacedBy: { id: string; name: string; type: string; seriesId: string | null } | null;
  file: { path: string | null; sizeBytes: number | null; bitrate: number | null; container: string | null; mediaStreams: string | null } | null;
}
