import { sql, type RawBuilder } from 'kysely';
import type { Db } from '../db/database.js';
import type { Granularity } from '../services/stats/local-time.js';

/** Granularité des séries temporelles : celles des dates, plus l'heure locale. */
export type TimeseriesGranularity = Granularity | 'hour';

/**
 * Lecture des statistiques. Toutes les requêtes lisent `stat_watches` avec `is_counted = 1` :
 * les seuils et le regroupement des reprises y sont déjà appliqués. Les dates `from` et `to` sont
 * des dates locales (fuseau des statistiques), bornes incluses, comparées à `local_date`. `since`
 * est un instant : seuls les visionnages commencés depuis cet instant comptent (24 h glissantes).
 */

export type StatsMediaType = 'Movie' | 'Episode';

export interface WatchFilter {
  from?: string;
  to?: string;
  since?: Date;
  userId?: string;
  libraryId?: string;
  mediaType?: StatsMediaType;
  itemId?: string;
  seriesId?: string;
  seasonId?: string;
}

export interface TotalsRow {
  watchCount: number;
  totalPlayMs: number;
  completedCount: number;
  userCount: number;
  itemCount: number;
  firstStartedAt: Date | null;
  lastEndedAt: Date | null;
}

export interface CountRow {
  watchCount: number;
  totalPlayMs: number;
}

/** Regroupement d'un classement de médias : par média, par série (épisodes), ou par titre (film ou série). */
export type MediaGrouping = 'item' | 'series' | 'title';
export type RankingSort = 'plays' | 'duration';
export type TimeseriesGroupBy = 'none' | 'library' | 'mediaType' | 'user';

export interface RankedMediaRow extends CountRow {
  id: string;
  completedCount: number;
  userCount: number;
  lastWatchedAt: Date | null;
}

export interface RankedUserRow extends CountRow {
  id: string;
  completedCount: number;
  itemCount: number;
  lastWatchedAt: Date | null;
}

export interface SessionBreakdownRow {
  key: string | null;
  sessionCount: number;
  totalPlayMs: number;
  userCount: number;
}

export interface MediaInfoRow {
  id: string;
  name: string;
  type: string;
  seriesId: string | null;
  seasonId: string | null;
  libraryId: string | null;
  indexNumber: number | null;
  parentIndexNumber: number | null;
  productionYear: number | null;
  runtimeTicks: number | null;
  imageTags: string | null;
  primaryBlurhash: string | null;
  isPlaceholder: boolean;
  archived: boolean;
}

const num = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));
const date = (value: unknown) => (value === null || value === undefined ? null : value instanceof Date ? value : new Date(String(value)));

interface MediaDbRow {
  id: string;
  name: string;
  type: string;
  series_id: string | null;
  season_id: string | null;
  library_id: string | null;
  index_number: number | null;
  parent_index_number: number | null;
  production_year: number | null;
  runtime_ticks: number | string | null;
  image_tags: string | null;
  primary_blurhash: string | null;
  is_placeholder: number;
  archived_at: Date | null;
}

const toMediaInfo = (row: MediaDbRow): MediaInfoRow => ({
  id: row.id,
  name: row.name,
  type: row.type,
  seriesId: row.series_id,
  seasonId: row.season_id,
  libraryId: row.library_id,
  indexNumber: row.index_number,
  parentIndexNumber: row.parent_index_number,
  productionYear: row.production_year,
  runtimeTicks: row.runtime_ticks === null ? null : Number(row.runtime_ticks),
  imageTags: row.image_tags,
  primaryBlurhash: row.primary_blurhash,
  isPlaceholder: row.is_placeholder === 1,
  archived: row.archived_at !== null,
});

export interface LibraryRow {
  id: string;
  name: string;
  collectionType: string | null;
  primaryImageTag: string | null;
  isTracked: boolean;
  archived: boolean;
  watchCount: number;
  totalPlayMs: number;
  userCount: number;
  lastWatchedAt: Date | null;
  /** Titre du dernier visionnage de la période : le film, ou la série d'un épisode. */
  lastWatchedTitle: string | null;
}

/** Contenu non archivé d'une bibliothèque. */
export interface LibraryContent {
  itemCounts: Record<string, number>;
  sizeBytes: number;
  /** Somme des durées des films et des épisodes (ms). */
  runtimeMs: number;
}

export interface CatalogQuery {
  type: 'Movie' | 'Series';
  period: Pick<WatchFilter, 'from' | 'to' | 'since'>;
  libraryId?: string;
  search?: string;
  includeDeleted: boolean;
  sort: 'title' | 'plays' | 'duration' | 'added' | 'year' | 'lastWatched';
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface CatalogStatsRow {
  dateCreated?: Date | null;
  watchCount: number;
  totalPlayMs: number;
  userCount: number;
  lastWatchedAt: Date | null;
}

export interface EpisodeRow {
  id: string;
  name: string;
  indexNumber: number | null;
  parentIndexNumber: number | null;
  runtimeTicks: number | null;
  premiereDate: Date | null;
  isPlaceholder: boolean;
  archived: boolean;
  seasonId: string | null;
  seasonName: string | null;
  seasonIndex: number | null;
}

export interface SeriesProgressRow {
  userId: string;
  watchedEpisodes: number;
  completedEpisodes: number;
  totalPlayMs: number;
  lastWatchedAt: Date | null;
  lastEpisodeId: string | null;
}

interface UserTotalsDbRow {
  user_id: string;
  watch_count: unknown;
  total_play_ms: unknown;
  completed_count: unknown;
  item_count: unknown;
  last_watched_at: unknown;
}

const toRankedUser = (row: UserTotalsDbRow): RankedUserRow => ({
  id: row.user_id,
  watchCount: num(row.watch_count),
  totalPlayMs: num(row.total_play_ms),
  completedCount: num(row.completed_count),
  itemCount: num(row.item_count),
  lastWatchedAt: date(row.last_watched_at),
});

interface UserDbRow {
  id: string;
  name: string;
  primary_image_tag: string | null;
  is_administrator: number;
  excluded_from_stats: number;
  archived_at: Date | null;
}

const toUserInfo = (row: UserDbRow) => ({
  id: row.id,
  name: row.name,
  primaryImageTag: row.primary_image_tag,
  isAdministrator: row.is_administrator === 1,
  excludedFromStats: row.excluded_from_stats === 1,
  archived: row.archived_at !== null,
});

const TITLE_KEY = sql<string>`CASE WHEN w.media_type = 'Episode' AND w.series_id IS NOT NULL THEN w.series_id ELSE w.item_id END`;

const PERIOD_KEYS: Record<TimeseriesGranularity, RawBuilder<string>> = {
  hour: sql<string>`CONCAT(DATE_FORMAT(w.local_date, '%Y-%m-%d'), 'T', LPAD(w.local_hour, 2, '0'))`,
  day: sql<string>`DATE_FORMAT(w.local_date, '%Y-%m-%d')`,
  week: sql<string>`w.local_week`,
  month: sql<string>`w.local_month`,
  year: sql<string>`CAST(w.local_year AS CHAR)`,
};

const GROUP_KEYS: Record<TimeseriesGroupBy, RawBuilder<string | null>> = {
  none: sql<string>`'all'`,
  library: sql<string | null>`w.library_id`,
  mediaType: sql<string>`w.media_type`,
  user: sql<string>`w.user_id`,
};

export class StatsQueryRepository {
  constructor(private readonly db: Db) {}

  /** Visionnages comptés, filtrés. */
  private counted(filter: WatchFilter) {
    let query = this.db.selectFrom('stat_watches as w').where('w.is_counted', '=', 1);
    if (filter.from !== undefined) query = query.where(sql<boolean>`w.local_date >= ${filter.from}`);
    if (filter.to !== undefined) query = query.where(sql<boolean>`w.local_date <= ${filter.to}`);
    if (filter.since !== undefined) query = query.where('w.watched_at', '>=', filter.since);
    if (filter.userId !== undefined) query = query.where('w.user_id', '=', filter.userId);
    if (filter.libraryId !== undefined) query = query.where('w.library_id', '=', filter.libraryId);
    if (filter.mediaType !== undefined) query = query.where('w.media_type', '=', filter.mediaType);
    if (filter.itemId !== undefined) query = query.where('w.item_id', '=', filter.itemId);
    if (filter.seriesId !== undefined) query = query.where('w.series_id', '=', filter.seriesId);
    if (filter.seasonId !== undefined) {
      const seasonId = filter.seasonId;
      query = query.where('w.item_id', 'in', (eb) => eb.selectFrom('media_items as season_items').select('season_items.id').where('season_items.season_id', '=', seasonId));
    }
    return query;
  }

  async totals(filter: WatchFilter): Promise<TotalsRow> {
    const row = await this.counted(filter)
      .select([
        sql<number>`COUNT(*)`.as('watch_count'),
        sql<number>`COALESCE(SUM(w.total_play_ms), 0)`.as('total_play_ms'),
        sql<number>`COALESCE(SUM(w.is_completed), 0)`.as('completed_count'),
        sql<number>`COUNT(DISTINCT w.user_id)`.as('user_count'),
        sql<number>`COUNT(DISTINCT w.item_id)`.as('item_count'),
        sql<Date | null>`MIN(w.first_started_at)`.as('first_started_at'),
        sql<Date | null>`MAX(w.last_ended_at)`.as('last_ended_at'),
      ])
      .executeTakeFirstOrThrow();
    return {
      watchCount: num(row.watch_count),
      totalPlayMs: num(row.total_play_ms),
      completedCount: num(row.completed_count),
      userCount: num(row.user_count),
      itemCount: num(row.item_count),
      firstStartedAt: date(row.first_started_at),
      lastEndedAt: date(row.last_ended_at),
    };
  }

  async totalsByMediaType(filter: WatchFilter): Promise<(CountRow & { mediaType: string })[]> {
    const rows = await this.counted(filter)
      .select(['w.media_type', sql<number>`COUNT(*)`.as('watch_count'), sql<number>`SUM(w.total_play_ms)`.as('total_play_ms')])
      .groupBy('w.media_type')
      .orderBy('w.media_type')
      .execute();
    return rows.map((row) => ({ mediaType: row.media_type, watchCount: num(row.watch_count), totalPlayMs: num(row.total_play_ms) }));
  }

  /** Totaux par bibliothèque (`libraryId` nul : bibliothèque inconnue). */
  async totalsByLibrary(filter: WatchFilter): Promise<(CountRow & { libraryId: string | null })[]> {
    const rows = await this.counted(filter)
      .select(['w.library_id', sql<number>`COUNT(*)`.as('watch_count'), sql<number>`SUM(w.total_play_ms)`.as('total_play_ms')])
      .groupBy('w.library_id')
      .execute();
    return rows.map((row) => ({ libraryId: row.library_id, watchCount: num(row.watch_count), totalPlayMs: num(row.total_play_ms) }));
  }

  /**
   * Toutes les bibliothèques connues, par nom, avec leurs chiffres sur la période (visionnages
   * comptés dont la bibliothèque est connue) et le titre de leur dernier visionnage.
   */
  async listLibraries(filter: WatchFilter): Promise<LibraryRow[]> {
    // Dernier visionnage de chaque bibliothèque (fonction de fenêtre, MariaDB ≥ 10.2), même ordre que `lastWatchedAt`.
    const ranked = this.counted(filter)
      .where('w.library_id', 'is not', null)
      .select(['w.library_id', 'w.item_id', 'w.series_id', sql<number>`ROW_NUMBER() OVER (PARTITION BY w.library_id ORDER BY w.last_ended_at DESC, w.id DESC)`.as('rn')])
      .as('ranked');
    const [libraries, totals, latest] = await Promise.all([
      this.db
        .selectFrom('libraries')
        .select(['id', 'name', 'collection_type', 'primary_image_tag', 'is_tracked', 'archived_at'])
        .orderBy('name')
        .orderBy('id')
        .execute(),
      this.counted(filter)
        .where('w.library_id', 'is not', null)
        .select([
          'w.library_id',
          sql<number>`COUNT(*)`.as('watch_count'),
          sql<number>`SUM(w.total_play_ms)`.as('total_play_ms'),
          sql<number>`COUNT(DISTINCT w.user_id)`.as('user_count'),
          sql<Date | null>`MAX(w.last_ended_at)`.as('last_watched_at'),
        ])
        .groupBy('w.library_id')
        .execute(),
      this.db
        .selectFrom(ranked)
        .innerJoin('media_items as item', 'item.id', 'ranked.item_id')
        .leftJoin('media_items as series', 'series.id', 'ranked.series_id')
        .select(['ranked.library_id', 'item.name as item_name', 'series.name as series_name'])
        .where('ranked.rn', '=', 1)
        .execute(),
    ]);
    const byLibrary = new Map(totals.map((row) => [row.library_id, row]));
    const titles = new Map(latest.map((row) => [row.library_id, row.series_name ?? row.item_name]));
    return libraries.map((row) => {
      const total = byLibrary.get(row.id);
      return {
        id: row.id,
        name: row.name,
        collectionType: row.collection_type,
        primaryImageTag: row.primary_image_tag,
        isTracked: row.is_tracked === 1,
        archived: row.archived_at !== null,
        watchCount: num(total?.watch_count),
        totalPlayMs: num(total?.total_play_ms),
        userCount: num(total?.user_count),
        lastWatchedAt: date(total?.last_watched_at),
        lastWatchedTitle: titles.get(row.id) ?? null,
      };
    });
  }

  /** Contenu non archivé des bibliothèques : médias par type, taille des fichiers, durée des films et épisodes. */
  async libraryContents(libraryIds?: readonly string[]): Promise<Map<string, LibraryContent>> {
    if (libraryIds !== undefined && libraryIds.length === 0) return new Map();
    let counts = this.db
      .selectFrom('media_items')
      .select([
        'library_id',
        'type',
        sql<number>`COUNT(*)`.as('n'),
        sql<number>`COALESCE(SUM(CASE WHEN type IN ('Movie', 'Episode') THEN runtime_ticks END), 0)`.as('runtime_ticks'),
      ])
      .where('archived_at', 'is', null)
      .where('library_id', 'is not', null)
      .groupBy(['library_id', 'type']);
    let sizes = this.db
      .selectFrom('media_files as f')
      .innerJoin('media_items as i', 'i.id', 'f.item_id')
      .select(['i.library_id', sql<number>`COALESCE(SUM(f.size_bytes), 0)`.as('size_bytes')])
      .where('i.archived_at', 'is', null)
      .where('i.library_id', 'is not', null)
      .groupBy('i.library_id');
    if (libraryIds !== undefined) {
      counts = counts.where('library_id', 'in', libraryIds);
      sizes = sizes.where('i.library_id', 'in', libraryIds);
    }
    const [countRows, sizeRows] = await Promise.all([counts.execute(), sizes.execute()]);
    const contents = new Map<string, LibraryContent>();
    const entry = (id: string) => {
      let value = contents.get(id);
      if (!value) {
        value = { itemCounts: {}, sizeBytes: 0, runtimeMs: 0 };
        contents.set(id, value);
      }
      return value;
    };
    for (const row of countRows) {
      if (row.library_id === null) continue;
      const content = entry(row.library_id);
      content.itemCounts[row.type] = num(row.n);
      // 1 tick Jellyfin = 100 ns.
      content.runtimeMs += Math.round(num(row.runtime_ticks) / 10_000);
    }
    for (const row of sizeRows) if (row.library_id !== null) entry(row.library_id).sizeBytes = num(row.size_bytes);
    return contents;
  }

  /** Totaux depuis plusieurs dates (aujourd'hui, 7 jours, 30 jours…) en une seule requête. */
  async totalsSince(filter: WatchFilter, since: readonly { key: string; from: string }[]): Promise<(CountRow & { key: string })[]> {
    if (since.length === 0) return [];
    const row = (await this.counted(filter)
      .select(
        since.flatMap((window, index) => [
          sql<number>`COALESCE(SUM(w.local_date >= ${window.from}), 0)`.as(`c${index}`),
          sql<number>`COALESCE(SUM(CASE WHEN w.local_date >= ${window.from} THEN w.total_play_ms ELSE 0 END), 0)`.as(`d${index}`),
        ]),
      )
      .executeTakeFirstOrThrow()) as Record<string, unknown>;
    return since.map((window, index) => ({ key: window.key, watchCount: num(row[`c${index}`]), totalPlayMs: num(row[`d${index}`]) }));
  }

  async topMedia(filter: WatchFilter, grouping: MediaGrouping, sort: RankingSort, limit: number): Promise<RankedMediaRow[]> {
    const key = grouping === 'title' ? TITLE_KEY : grouping === 'series' ? sql<string>`w.series_id` : sql<string>`w.item_id`;
    let query = this.counted(filter);
    if (grouping === 'series') query = query.where('w.media_type', '=', 'Episode').where('w.series_id', 'is not', null);
    const rows = await query
      .select([
        key.as('id'),
        sql<number>`COUNT(*)`.as('watch_count'),
        sql<number>`SUM(w.total_play_ms)`.as('total_play_ms'),
        sql<number>`SUM(w.is_completed)`.as('completed_count'),
        sql<number>`COUNT(DISTINCT w.user_id)`.as('user_count'),
        sql<Date | null>`MAX(w.last_ended_at)`.as('last_watched_at'),
      ])
      .groupBy(key)
      .orderBy(sort === 'plays' ? sql`watch_count` : sql`total_play_ms`, 'desc')
      .orderBy(sort === 'plays' ? sql`total_play_ms` : sql`watch_count`, 'desc')
      .orderBy(key)
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      watchCount: num(row.watch_count),
      totalPlayMs: num(row.total_play_ms),
      completedCount: num(row.completed_count),
      userCount: num(row.user_count),
      lastWatchedAt: date(row.last_watched_at),
    }));
  }

  /** Chiffres par utilisateur, sans ordre ni limite. */
  private userTotalsQuery(filter: WatchFilter) {
    return this.counted(filter)
      .select([
        'w.user_id',
        sql<number>`COUNT(*)`.as('watch_count'),
        sql<number>`SUM(w.total_play_ms)`.as('total_play_ms'),
        sql<number>`SUM(w.is_completed)`.as('completed_count'),
        sql<number>`COUNT(DISTINCT w.item_id)`.as('item_count'),
        sql<Date | null>`MAX(w.last_ended_at)`.as('last_watched_at'),
      ])
      .groupBy('w.user_id');
  }

  async topUsers(filter: WatchFilter, sort: RankingSort, limit: number): Promise<RankedUserRow[]> {
    const rows = await this.userTotalsQuery(filter)
      .orderBy(sort === 'plays' ? sql`watch_count` : sql`total_play_ms`, 'desc')
      .orderBy(sort === 'plays' ? sql`total_play_ms` : sql`watch_count`, 'desc')
      .orderBy('w.user_id')
      .limit(limit)
      .execute();
    return rows.map(toRankedUser);
  }

  /** Chiffres de chaque utilisateur ayant au moins un visionnage compté (sans limite). */
  async userTotals(filter: WatchFilter): Promise<RankedUserRow[]> {
    return (await this.userTotalsQuery(filter).execute()).map(toRankedUser);
  }

  /** Tous les utilisateurs connus (archivés et exclus compris), par nom. */
  async listUsers(): Promise<{ id: string; name: string; primaryImageTag: string | null; isAdministrator: boolean; excludedFromStats: boolean; archived: boolean }[]> {
    const rows = await this.db
      .selectFrom('users')
      .select(['id', 'name', 'primary_image_tag', 'is_administrator', 'excluded_from_stats', 'archived_at'])
      .orderBy('name')
      .orderBy('id')
      .execute();
    return rows.map(toUserInfo);
  }

  /** Répartition des **sessions** des visionnages comptés par client ou par méthode de lecture. */
  async sessionBreakdown(filter: WatchFilter, by: 'client' | 'playMethod', limit: number): Promise<SessionBreakdownRow[]> {
    const column = by === 'client' ? sql<string | null>`s.client` : sql<string | null>`s.play_method`;
    const rows = await this.counted(filter)
      .innerJoin('stat_watch_sessions as l', 'l.watch_id', 'w.id')
      .innerJoin('playback_sessions as s', 's.id', 'l.session_id')
      .select([
        column.as('key'),
        sql<number>`COUNT(*)`.as('session_count'),
        sql<number>`SUM(s.play_duration_ms)`.as('total_play_ms'),
        sql<number>`COUNT(DISTINCT w.user_id)`.as('user_count'),
      ])
      .groupBy(column)
      .orderBy(sql`session_count`, 'desc')
      .orderBy(sql`total_play_ms`, 'desc')
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      key: row.key,
      sessionCount: num(row.session_count),
      totalPlayMs: num(row.total_play_ms),
      userCount: num(row.user_count),
    }));
  }

  async timeseries(filter: WatchFilter, granularity: TimeseriesGranularity, groupBy: TimeseriesGroupBy): Promise<(CountRow & { period: string; group: string | null })[]> {
    const period = PERIOD_KEYS[granularity];
    const group = GROUP_KEYS[groupBy];
    const rows = await this.counted(filter)
      .select([period.as('period'), group.as('grp'), sql<number>`COUNT(*)`.as('watch_count'), sql<number>`SUM(w.total_play_ms)`.as('total_play_ms')])
      .groupBy([period, group])
      .execute();
    return rows.map((row) => ({ period: String(row.period), group: row.grp, watchCount: num(row.watch_count), totalPlayMs: num(row.total_play_ms) }));
  }

  async heatmap(filter: WatchFilter): Promise<(CountRow & { dow: number; hour: number })[]> {
    const rows = await this.counted(filter)
      .select(['w.local_dow', 'w.local_hour', sql<number>`COUNT(*)`.as('watch_count'), sql<number>`SUM(w.total_play_ms)`.as('total_play_ms')])
      .groupBy(['w.local_dow', 'w.local_hour'])
      .execute();
    return rows.map((row) => ({ dow: row.local_dow, hour: row.local_hour, watchCount: num(row.watch_count), totalPlayMs: num(row.total_play_ms) }));
  }

  /** Visionnages par fiche porteuse des genres : la série pour un épisode, le média lui-même sinon. */
  async genreSources(filter: WatchFilter): Promise<(CountRow & { genres: string | null })[]> {
    const rows = await this.counted(filter)
      .innerJoin('media_items as g', (join) => join.on(sql<boolean>`g.id = ${TITLE_KEY}`))
      .select(['g.genres', sql<number>`COUNT(*)`.as('watch_count'), sql<number>`SUM(w.total_play_ms)`.as('total_play_ms')])
      .groupBy(['g.id', 'g.genres'])
      .execute();
    return rows.map((row) => ({ genres: row.genres, watchCount: num(row.watch_count), totalPlayMs: num(row.total_play_ms) }));
  }

  // --- Fiches (noms, existence) ---------------------------------------------------------

  async findMedia(ids: readonly string[]): Promise<MediaInfoRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .selectFrom('media_items')
      .select([
        'id', 'name', 'type', 'series_id', 'season_id', 'library_id', 'index_number', 'parent_index_number',
        'production_year', 'runtime_ticks', 'image_tags', 'primary_blurhash', 'is_placeholder', 'archived_at',
      ])
      .where('id', 'in', ids)
      .execute();
    return rows.map(toMediaInfo);
  }

  async findUsers(ids: readonly string[]): Promise<{ id: string; name: string; primaryImageTag: string | null; isAdministrator: boolean; excludedFromStats: boolean; archived: boolean }[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .selectFrom('users')
      .select(['id', 'name', 'primary_image_tag', 'is_administrator', 'excluded_from_stats', 'archived_at'])
      .where('id', 'in', ids)
      .execute();
    return rows.map(toUserInfo);
  }

  async findLibraries(ids: readonly string[]): Promise<{ id: string; name: string; collectionType: string | null; isTracked: boolean; archived: boolean }[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .selectFrom('libraries')
      .select(['id', 'name', 'collection_type', 'is_tracked', 'archived_at'])
      .where('id', 'in', ids)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      collectionType: row.collection_type,
      isTracked: row.is_tracked === 1,
      archived: row.archived_at !== null,
    }));
  }


  // --- Catalogue (phase 16) -----------------------------------------------------------------

  /**
   * Films ou séries du catalogue avec leurs chiffres sur la période : un film par `item_id`, une série
   * par `series_id` de ses épisodes. La période ne filtre que les chiffres, pas la liste.
   */
  async catalog(query: CatalogQuery): Promise<{ total: number; rows: (MediaInfoRow & CatalogStatsRow)[] }> {
    const key = query.type === 'Series' ? sql<string>`w.series_id` : sql<string>`w.item_id`;
    const stats = this.counted({ ...query.period, mediaType: query.type === 'Series' ? 'Episode' : 'Movie' })
      .where(key, 'is not', null)
      .select([
        key.as('id'),
        sql<number>`COUNT(*)`.as('watch_count'),
        sql<number>`SUM(w.total_play_ms)`.as('total_play_ms'),
        sql<number>`COUNT(DISTINCT w.user_id)`.as('user_count'),
        sql<Date | null>`MAX(w.last_ended_at)`.as('last_watched_at'),
      ])
      .groupBy(key);

    // Date d'ajout d'une série : celle de son dernier épisode présent (une nouvelle saison la fait remonter).
    const lastEpisodes = this.db
      .selectFrom('media_items as ep')
      .select(['ep.series_id', sql<Date | null>`MAX(ep.date_created)`.as('last_added')])
      .where('ep.type', '=', 'Episode')
      .where('ep.archived_at', 'is', null)
      .where('ep.is_placeholder', '=', 0)
      .groupBy('ep.series_id');
    let base = this.db
      .selectFrom('media_items as i')
      .leftJoin(stats.as('s'), 's.id', 'i.id')
      .leftJoin(lastEpisodes.as('e'), 'e.series_id', 'i.id')
      .where('i.type', '=', query.type);
    const addedAt =
      query.type === 'Series'
        ? sql<Date | null>`COALESCE(GREATEST(i.date_created, e.last_added), i.date_created, e.last_added)`
        : sql<Date | null>`i.date_created`;
    if (!query.includeDeleted) base = base.where('i.archived_at', 'is', null).where('i.is_placeholder', '=', 0);
    if (query.libraryId !== undefined) base = base.where('i.library_id', '=', query.libraryId);
    if (query.search) {
      // Caractères spéciaux de LIKE (`\`, `%`, `_`) cherchés tels quels.
      const pattern = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
      base = base.where((eb) => eb.or([eb('i.name', 'like', pattern), eb('i.sort_name', 'like', pattern)]));
    }

    const desc = query.order === 'desc';
    const direction = desc ? 'desc' : 'asc';
    const sortColumn = {
      title: sql`COALESCE(i.sort_name, i.name)`,
      plays: sql`COALESCE(s.watch_count, 0)`,
      duration: sql`COALESCE(s.total_play_ms, 0)`,
      added: addedAt,
      year: sql`i.production_year`,
      lastWatched: sql`s.last_watched_at`,
    }[query.sort];
    let ordered = base
      .select([
        'i.id', 'i.name', 'i.type', 'i.series_id', 'i.season_id', 'i.library_id', 'i.index_number', 'i.parent_index_number',
        'i.production_year', 'i.runtime_ticks', 'i.image_tags', 'i.primary_blurhash', 'i.is_placeholder', 'i.archived_at', 'i.date_created',
        's.watch_count', 's.total_play_ms', 's.user_count', 's.last_watched_at', addedAt.as('added_at'),
      ])
      // Valeurs inconnues (année, date) toujours en dernier, quel que soit le sens.
      .orderBy(sql`${sortColumn} IS NULL`)
      .orderBy(sortColumn, direction);
    // Ex aequo départagés comme les classements (/stats/top-media) : visionnages ↔ temps, puis titre.
    if (query.sort === 'plays') ordered = ordered.orderBy(sql`COALESCE(s.total_play_ms, 0)`, direction);
    if (query.sort === 'duration') ordered = ordered.orderBy(sql`COALESCE(s.watch_count, 0)`, direction);
    if (query.sort !== 'title') ordered = ordered.orderBy(sql`COALESCE(i.sort_name, i.name)`);
    const [countRow, rows] = await Promise.all([
      base.select(sql<number>`COUNT(*)`.as('n')).executeTakeFirstOrThrow(),
      ordered.orderBy('i.id').limit(query.limit).offset(query.offset).execute(),
    ]);
    return {
      total: num(countRow.n),
      rows: rows.map((row) => ({
        ...toMediaInfo(row),
        dateCreated: date(row.added_at),
        watchCount: num(row.watch_count),
        totalPlayMs: num(row.total_play_ms),
        userCount: num(row.user_count),
        lastWatchedAt: date(row.last_watched_at),
      })),
    };
  }

  /** Épisodes d'une série (supprimés compris) avec leurs chiffres de toutes les périodes. */
  async seriesEpisodes(seriesId: string): Promise<(EpisodeRow & CatalogStatsRow)[]> {
    const stats = this.counted({ seriesId })
      .select([
        'w.item_id',
        sql<number>`COUNT(*)`.as('watch_count'),
        sql<number>`SUM(w.total_play_ms)`.as('total_play_ms'),
        sql<number>`COUNT(DISTINCT w.user_id)`.as('user_count'),
        sql<Date | null>`MAX(w.last_ended_at)`.as('last_watched_at'),
      ])
      .groupBy('w.item_id');
    const rows = await this.db
      .selectFrom('media_items as e')
      .leftJoin(stats.as('s'), 's.item_id', 'e.id')
      .leftJoin('media_items as season', 'season.id', 'e.season_id')
      .select([
        'e.id', 'e.name', 'e.index_number', 'e.parent_index_number', 'e.runtime_ticks', 'e.premiere_date', 'e.is_placeholder', 'e.archived_at',
        'e.season_id', 'season.name as season_name', 'season.index_number as season_index',
        's.watch_count', 's.total_play_ms', 's.user_count', 's.last_watched_at',
      ])
      .where('e.type', '=', 'Episode')
      .where('e.series_id', '=', seriesId)
      .orderBy(sql`COALESCE(season.index_number, e.parent_index_number) IS NULL`)
      .orderBy(sql`COALESCE(season.index_number, e.parent_index_number)`)
      .orderBy(sql`e.index_number IS NULL`)
      .orderBy('e.index_number')
      .orderBy('e.name')
      .execute();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      indexNumber: row.index_number,
      parentIndexNumber: row.parent_index_number,
      runtimeTicks: row.runtime_ticks === null ? null : Number(row.runtime_ticks),
      premiereDate: date(row.premiere_date),
      isPlaceholder: row.is_placeholder === 1,
      archived: row.archived_at !== null,
      seasonId: row.season_id,
      seasonName: row.season_name,
      seasonIndex: row.season_index,
      watchCount: num(row.watch_count),
      totalPlayMs: num(row.total_play_ms),
      userCount: num(row.user_count),
      lastWatchedAt: date(row.last_watched_at),
    }));
  }

  /** Progression de chaque utilisateur dans une série : épisodes vus, terminés, dernier épisode regardé (date de référence). */
  async seriesProgress(seriesId: string): Promise<SeriesProgressRow[]> {
    const totals = await this.counted({ seriesId })
      .select([
        'w.user_id',
        sql<number>`COUNT(DISTINCT w.item_id)`.as('watched'),
        sql<number>`COUNT(DISTINCT CASE WHEN w.is_completed = 1 THEN w.item_id END)`.as('completed'),
        sql<number>`SUM(w.total_play_ms)`.as('total_play_ms'),
        sql<Date | null>`MAX(w.last_ended_at)`.as('last_watched_at'),
      ])
      .groupBy('w.user_id')
      .execute();
    // Dernier épisode commencé par utilisateur (fonction de fenêtre, MariaDB ≥ 10.2).
    const latest = await sql<{ user_id: string; item_id: string }>`
      SELECT user_id, item_id FROM (
        SELECT w.user_id, w.item_id, ROW_NUMBER() OVER (PARTITION BY w.user_id ORDER BY w.watched_at DESC, w.id DESC) AS rn
        FROM stat_watches w WHERE w.is_counted = 1 AND w.series_id = ${seriesId}
      ) ranked WHERE rn = 1`.execute(this.db);
    const lastByUser = new Map(latest.rows.map((row) => [row.user_id, row.item_id]));
    return totals.map((row) => ({
      userId: row.user_id,
      watchedEpisodes: num(row.watched),
      completedEpisodes: num(row.completed),
      totalPlayMs: num(row.total_play_ms),
      lastWatchedAt: date(row.last_watched_at),
      lastEpisodeId: lastByUser.get(row.user_id) ?? null,
    }));
  }
}
