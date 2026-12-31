import { sql } from 'kysely';
import type { Db } from '../db/database.js';
import type { MediaInfoRow } from './stats-query.repository.js';

export type UnwatchedType = 'Movie' | 'Series';
export type UnwatchedSort = 'title' | 'added' | 'lastWatched' | 'size';

export interface UnwatchedQuery {
  /** Films, séries, ou les deux si absent. */
  type?: UnwatchedType;
  libraryId?: string;
  /** Dernier visionnage avant cet instant ; absent : jamais regardé. */
  watchedBefore?: Date;
  /** Ajouté avant cet instant (une date d'ajout inconnue est gardée). */
  addedBefore?: Date;
  /** Durée minimale d'une lecture pour compter (réglage des statistiques). */
  minPlayMs: number;
  sort: UnwatchedSort;
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface UnwatchedRow {
  media: MediaInfoRow;
  libraryName: string;
  seasonCount: number | null;
  sizeBytes: number | null;
  dateCreated: Date | null;
  lastWatchedAt: Date | null;
}

export interface UnwatchedSummary {
  movieCount: number;
  seriesCount: number;
  sizeBytes: number;
  largestSizeBytes: number;
  /** Taille de tous les médias du même périmètre (type et bibliothèque), regardés ou non. */
  scopeSizeBytes: number;
}

const toDate = (value: Date | string | null) => (value === null || value instanceof Date ? value : new Date(value));
const orNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));

/**
 * Médias non regardés : films et séries présents dans Jellyfin (bibliothèques suivies), avec leur taille et
 * leur dernier visionnage. Une série compte en entier : un seul épisode vu suffit, et sa date d'ajout est
 * celle de son dernier épisode. Une série sans épisode présent n'occupe rien : elle est écartée.
 *
 * Le dernier visionnage réunit les visionnages comptés des statistiques et, ce que celles-ci ignorent, les
 * lectures des utilisateurs exclus et les lectures en cours : un média qu'ils regardent n'est pas « non regardé ».
 */
export class UnwatchedMediaRepository {
  constructor(private readonly db: Db) {}

  async list(query: UnwatchedQuery): Promise<{ summary: UnwatchedSummary; rows: UnwatchedRow[] }> {
    const watched = sql`(
      SELECT media_id, MAX(seen_at) AS last_watched_at FROM (
        SELECT CASE WHEN w.media_type = 'Episode' THEN w.series_id ELSE w.item_id END AS media_id, COALESCE(w.last_ended_at, w.first_started_at) AS seen_at
        FROM stat_watches w WHERE w.is_counted = 1
        UNION ALL
        SELECT CASE WHEN mi.type = 'Episode' THEN COALESCE(ps.series_id, mi.series_id) ELSE ps.item_id END, COALESCE(ps.ended_at, ps.last_event_at)
        FROM playback_sessions ps
        INNER JOIN users u ON u.id = ps.user_id
        INNER JOIN media_items mi ON mi.id = ps.item_id
        WHERE ps.hidden_at IS NULL AND ps.play_duration_ms >= ${query.minPlayMs} AND (u.excluded_from_stats = 1 OR ps.state = 'active')
      ) seen GROUP BY media_id
    )`;
    const episodes = sql`(
      SELECT ep.series_id, COUNT(DISTINCT ep.season_id) AS season_count, MAX(ep.date_created) AS last_added, SUM(f.size_bytes) AS size_bytes
      FROM media_items ep LEFT JOIN media_files f ON f.item_id = ep.id
      WHERE ep.type = 'Episode' AND ep.archived_at IS NULL AND ep.is_placeholder = 0
      GROUP BY ep.series_id
    )`;
    // Tout le périmètre (type, bibliothèque), avec la marque « retenu » : le total sert au pourcentage.
    const scope = sql`(
      SELECT i.id, i.name, i.type, COALESCE(i.sort_name, i.name) AS sort_title, i.library_id, l.name AS library_name, i.production_year, i.image_tags,
        i.primary_blurhash, e.season_count, s.last_watched_at,
        CASE WHEN i.type = 'Series' THEN e.size_bytes ELSE mf.size_bytes END AS size_bytes,
        CASE WHEN i.type = 'Series' THEN COALESCE(GREATEST(i.date_created, e.last_added), i.date_created, e.last_added) ELSE i.date_created END AS added_at
      FROM media_items i
      INNER JOIN libraries l ON l.id = i.library_id AND l.is_tracked = 1 AND l.archived_at IS NULL
      LEFT JOIN media_files mf ON mf.item_id = i.id
      LEFT JOIN ${episodes} e ON e.series_id = i.id
      LEFT JOIN ${watched} s ON s.media_id = i.id
      WHERE i.type IN (${sql.join(query.type ? [query.type] : ['Movie', 'Series'])}) AND i.archived_at IS NULL AND i.is_placeholder = 0
        AND (i.type = 'Movie' OR e.series_id IS NOT NULL)
        ${query.libraryId === undefined ? sql`` : sql`AND i.library_id = ${query.libraryId}`}
    )`;
    const kept = sql`(${query.watchedBefore === undefined ? sql`m.last_watched_at IS NULL` : sql`m.last_watched_at < ${query.watchedBefore}`}
      ${query.addedBefore === undefined ? sql`` : sql`AND (m.added_at IS NULL OR m.added_at < ${query.addedBefore})`})`;
    const column = { title: sql`m.sort_title`, added: sql`m.added_at`, lastWatched: sql`m.last_watched_at`, size: sql`m.size_bytes` }[query.sort];

    const [totals, page] = await Promise.all([
      sql<Record<'movies' | 'series' | 'size' | 'largest' | 'scope_size', number | string | null>>`
        SELECT SUM(${kept} AND m.type = 'Movie') AS movies, SUM(${kept} AND m.type = 'Series') AS series,
          SUM(CASE WHEN ${kept} THEN m.size_bytes END) AS size, MAX(CASE WHEN ${kept} THEN m.size_bytes END) AS largest, SUM(m.size_bytes) AS scope_size
        FROM ${scope} m`.execute(this.db),
      sql<{
        id: string; name: string; type: string; library_id: string; library_name: string; production_year: number | null; image_tags: string | null;
        primary_blurhash: string | null; season_count: number | string | null; last_watched_at: Date | string | null; size_bytes: number | string | null; added_at: Date | string | null;
      }>`
        SELECT m.* FROM ${scope} m WHERE ${kept}
        ORDER BY ${column} IS NULL, ${column} ${query.order === 'desc' ? sql`DESC` : sql`ASC`}, m.sort_title, m.id
        LIMIT ${query.limit} OFFSET ${query.offset}`.execute(this.db),
    ]);
    const total = totals.rows[0];
    return {
      summary: {
        movieCount: Number(total?.movies ?? 0),
        seriesCount: Number(total?.series ?? 0),
        sizeBytes: Number(total?.size ?? 0),
        largestSizeBytes: Number(total?.largest ?? 0),
        scopeSizeBytes: Number(total?.scope_size ?? 0),
      },
      rows: page.rows.map((row) => ({
        media: {
          id: row.id, name: row.name, type: row.type, seriesId: null, seasonId: null, libraryId: row.library_id, indexNumber: null, parentIndexNumber: null,
          productionYear: row.production_year, runtimeTicks: null, imageTags: row.image_tags, primaryBlurhash: row.primary_blurhash, isPlaceholder: false, archived: false,
        },
        libraryName: row.library_name,
        seasonCount: row.type === 'Series' ? Number(row.season_count ?? 0) : null,
        sizeBytes: orNull(row.size_bytes),
        dateCreated: toDate(row.added_at),
        lastWatchedAt: toDate(row.last_watched_at),
      })),
    };
  }
}
