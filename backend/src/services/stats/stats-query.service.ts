import type {
  CompareResponse,
  EntityStatsDto,
  GenresResponse,
  HeatmapResponse,
  ItemStatsResponse,
  LibraryListResponse,
  LibraryShareDto,
  LibraryStatsResponse,
  SessionBreakdownResponse,
  StatsGranularity,
  StatsGroupBy,
  StatsMediaRefDto,
  StatsOverviewResponse,
  StatsPeriodDto,
  StatsRankingSort,
  StatsTotalsDto,
  TimeseriesResponse,
  TopMediaResponse,
  TopMediaType,
  TopUsersResponse,
  CatalogResponse,
  SeasonEntryDto,
  SeriesEpisodesResponse,
  SeriesProgressDto,
  UserListEntryDto,
  UserListResponse,
  UserStatsResponse,
} from '@contracts';
import { competitionRanks } from './ranking.js';
import type { CatalogQuery, MediaInfoRow, StatsMediaType, StatsQueryRepository, TotalsRow, WatchFilter } from '../../repositories/stats-query.repository.js';
import { addDays, addMonthsToMonthStart, daysBetweenInclusive, enumerateHours, enumeratePeriods, localParts, localToday, zonedTimeToUtc } from './local-time.js';
import type { StatsSettingsService } from './stats-settings.js';
import { MessageError } from '../../lib/message-error.js';
import type { ApiMessageKey, ApiMessageParams } from '@contracts';
import { PLACEHOLDER_NAMES } from '../../lib/placeholder-names.js';

/**
 * Lecture des statistiques pour l'API : périodes par défaut, séries temporelles complètes (sans trou),
 * comparaison de périodes, genres (ceux de la série pour un épisode), statistiques par entité.
 */

export interface StatsScope {
  from?: string;
  to?: string;
  /** Instant ISO 8601 : visionnages commencés depuis cet instant (24 h glissantes). */
  since?: string;
  userId?: string;
  libraryId?: string;
  mediaType?: StatsMediaType;
  /** Film, épisode, saison (ses épisodes) ou série (ses épisodes). */
  itemId?: string;
}

/** Paramètres incohérents (intervalle inversé, trop de périodes) : erreur de saisie, pas une panne. */
export class StatsRangeError extends MessageError {
  constructor(key: ApiMessageKey, params?: ApiMessageParams) {
    super(key, params);
    this.name = 'StatsRangeError';
  }
}

/** Nombre maximal de périodes d'une série temporelle (≈ 2,7 ans par jour). */
export const MAX_TIMESERIES_PERIODS = 1000;

const MEDIA_TYPE_LABELS: Record<string, string> = { Movie: 'Movies', Episode: 'Shows', Other: 'Others' };
/** Libellé des visionnages sans bibliothèque (médias supprimés, connus seulement par l'import Jellystat). */
const UNKNOWN_LIBRARY = 'Unknown library';

/** Nom d'une saison ; sans nom dans Jellyfin, nom calculé (en anglais) et son code, traduit par l'interface. */
export function seasonName(name: string | null, index: number | null): Pick<SeasonEntryDto, 'name' | 'placeholder'> {
  if (name !== null) return { name };
  return index === null ? { name: 'Other episodes', placeholder: 'otherEpisodes' } : { name: `Season ${index}`, placeholder: 'season' };
}

export class StatsQueryService {
  constructor(
    private readonly repository: StatsQueryRepository,
    private readonly settings: StatsSettingsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(scope: StatsScope): Promise<StatsOverviewResponse> {
    const timezone = await this.timezone();
    const filter = await this.filterOf(scope);
    const [totals, byMediaType, byLibraryRows] = await Promise.all([
      this.repository.totals(filter),
      this.repository.totalsByMediaType(filter),
      this.repository.totalsByLibrary(filter),
    ]);
    const names = await this.groupLabels('library', byLibraryRows.map((row) => row.libraryId));
    const byLibrary = byLibraryRows
      .map((row): LibraryShareDto => ({ libraryId: row.libraryId, name: names.get(row.libraryId) ?? row.libraryId ?? UNKNOWN_LIBRARY, watchCount: row.watchCount, totalPlayMs: row.totalPlayMs }))
      .sort((a, b) => Number(a.libraryId === null) - Number(b.libraryId === null) || b.totalPlayMs - a.totalPlayMs || a.name.localeCompare(b.name, 'fr'));
    return { period: period(scope, timezone), totals: toTotals(totals), byMediaType, byLibrary };
  }

  /** Bibliothèques connues (archivées et non suivies comprises), par nom. */
  async libraries(scope: Pick<StatsScope, 'from' | 'to' | 'since'> = {}): Promise<LibraryListResponse> {
    const timezone = await this.timezone();
    const [rows, contents] = await Promise.all([this.repository.listLibraries(toFilter(scope)), this.repository.libraryContents()]);
    return {
      period: period(scope, timezone),
      items: rows.map((row) => ({
        ...row,
        lastWatchedAt: iso(row.lastWatchedAt),
        itemCounts: contents.get(row.id)?.itemCounts ?? {},
        sizeBytes: contents.get(row.id)?.sizeBytes ?? 0,
        contentRuntimeMs: contents.get(row.id)?.runtimeMs ?? 0,
      })),
    };
  }

  /** Films ou séries du catalogue, avec leurs chiffres sur la période (grille d'affiches). */
  async catalog(query: Omit<CatalogQuery, 'period'> & Pick<StatsScope, 'from' | 'to' | 'since'>): Promise<CatalogResponse> {
    const timezone = await this.timezone();
    const { from, to, since, ...rest } = query;
    const scope = { ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}), ...(since !== undefined ? { since } : {}) };
    const { total, rows } = await this.repository.catalog({ ...rest, period: toFilter(scope) });
    return {
      period: period(scope, timezone),
      total,
      items: rows.map((row) => ({
        media: toMediaRef(row, row.id),
        dateCreated: iso(row.dateCreated ?? null),
        watchCount: row.watchCount,
        totalPlayMs: row.totalPlayMs,
        userCount: row.userCount,
        lastWatchedAt: iso(row.lastWatchedAt),
      })),
    };
  }

  /** Saisons, épisodes et progression des utilisateurs d'une série ; `null` si ce n'est pas une série connue. */
  async seriesEpisodes(seriesId: string): Promise<SeriesEpisodesResponse | null> {
    const [series] = await this.repository.findMedia([seriesId]);
    if (!series || series.type !== 'Series') return null;
    const [episodes, progressRows] = await Promise.all([this.repository.seriesEpisodes(seriesId), this.repository.seriesProgress(seriesId)]);
    const seasons: SeasonEntryDto[] = [];
    const bySeason = new Map<string, SeasonEntryDto>();
    for (const episode of episodes) {
      const index = episode.seasonIndex ?? episode.parentIndexNumber;
      const key = episode.seasonId ?? (index === null ? 'aucune' : `n${index}`);
      let season = bySeason.get(key);
      if (!season) {
        season = { id: episode.seasonId, ...seasonName(episode.seasonName, index), indexNumber: index, episodes: [] };
        bySeason.set(key, season);
        seasons.push(season);
      }
      season.episodes.push({
        id: episode.id,
        name: episode.name,
        indexNumber: episode.indexNumber,
        parentIndexNumber: episode.parentIndexNumber,
        runtimeTicks: episode.runtimeTicks,
        premiereDate: iso(episode.premiereDate),
        isPlaceholder: episode.isPlaceholder,
        archived: episode.archived,
        watchCount: episode.watchCount,
        totalPlayMs: episode.totalPlayMs,
        userCount: episode.userCount,
        lastWatchedAt: iso(episode.lastWatchedAt),
      });
    }
    const users = new Map((await this.repository.findUsers(progressRows.map((row) => row.userId))).map((user) => [user.id, user]));
    const episodeById = new Map(episodes.map((episode) => [episode.id, episode]));
    const progress = progressRows
      .map((row): SeriesProgressDto => {
        const user = users.get(row.userId);
        const last = row.lastEpisodeId ? episodeById.get(row.lastEpisodeId) : undefined;
        return {
          user: { id: row.userId, name: user?.name ?? PLACEHOLDER_NAMES.user, primaryImageTag: user?.primaryImageTag ?? null, archived: user?.archived ?? false },
          watchedEpisodes: row.watchedEpisodes,
          completedEpisodes: row.completedEpisodes,
          totalPlayMs: row.totalPlayMs,
          lastEpisode: last ? { id: last.id, name: last.name, indexNumber: last.indexNumber, parentIndexNumber: last.parentIndexNumber } : null,
          lastWatchedAt: iso(row.lastWatchedAt),
        };
      })
      .sort((a, b) => b.watchedEpisodes - a.watchedEpisodes || b.totalPlayMs - a.totalPlayMs || a.user.name.localeCompare(b.user.name, 'fr'));
    return {
      episodeCount: episodes.filter((episode) => !episode.archived && !episode.isPlaceholder).length,
      seasons,
      progress,
    };
  }

  async topMedia(scope: StatsScope & { type?: TopMediaType; sort: StatsRankingSort; limit: number }): Promise<TopMediaResponse> {
    const timezone = await this.timezone();
    const filter = await this.filterOf(scope);
    if (scope.type === 'Movie') filter.mediaType = 'Movie';
    if (scope.type === 'Episode' || scope.type === 'Series') filter.mediaType = 'Episode';
    const grouping = scope.type === 'Series' ? 'series' : scope.type === undefined ? 'title' : 'item';
    const rows = await this.repository.topMedia(filter, grouping, scope.sort, scope.limit);
    const media = new Map((await this.repository.findMedia(rows.map((row) => row.id))).map((item) => [item.id, item]));
    return {
      period: period(scope, timezone),
      items: rows.map((row) => ({
        media: toMediaRef(media.get(row.id), row.id),
        watchCount: row.watchCount,
        totalPlayMs: row.totalPlayMs,
        completedCount: row.completedCount,
        userCount: row.userCount,
        lastWatchedAt: iso(row.lastWatchedAt),
      })),
    };
  }

  async topUsers(scope: StatsScope & { sort: StatsRankingSort; limit: number }): Promise<TopUsersResponse> {
    const timezone = await this.timezone();
    const rows = await this.repository.topUsers(await this.filterOf(scope), scope.sort, scope.limit);
    const users = new Map((await this.repository.findUsers(rows.map((row) => row.id))).map((user) => [user.id, user]));
    return {
      period: period(scope, timezone),
      items: rows.map((row) => {
        const user = users.get(row.id);
        return {
          user: { id: row.id, name: user?.name ?? PLACEHOLDER_NAMES.user, primaryImageTag: user?.primaryImageTag ?? null, archived: user?.archived ?? false },
          watchCount: row.watchCount,
          totalPlayMs: row.totalPlayMs,
          completedCount: row.completedCount,
          itemCount: row.itemCount,
          lastWatchedAt: iso(row.lastWatchedAt),
        };
      }),
    };
  }

  /**
   * Tous les utilisateurs connus avec leurs chiffres sur la période (zéro s'ils n'ont rien regardé)
   * et leur rang. Ordre : temps décroissant, puis nom.
   */
  async users(scope: Omit<StatsScope, 'userId'>): Promise<UserListResponse> {
    const timezone = await this.timezone();
    const [users, totals] = await Promise.all([this.repository.listUsers(), this.repository.userTotals(await this.filterOf(scope))]);
    const byUser = new Map(totals.map((row) => [row.id, row]));
    const rows = users.map((user) => ({ user, totals: byUser.get(user.id) }));
    const durationRanks = competitionRanks(rows.map((row) => row.totals?.totalPlayMs ?? 0));
    const playRanks = competitionRanks(rows.map((row) => row.totals?.watchCount ?? 0));
    const items = rows
      .map(({ user, totals: row }, index): UserListEntryDto => ({
        user,
        watchCount: row?.watchCount ?? 0,
        totalPlayMs: row?.totalPlayMs ?? 0,
        completedCount: row?.completedCount ?? 0,
        itemCount: row?.itemCount ?? 0,
        lastWatchedAt: iso(row?.lastWatchedAt ?? null),
        rank: { duration: durationRanks[index] ?? null, plays: playRanks[index] ?? null },
      }))
      .sort((a, b) => b.totalPlayMs - a.totalPlayMs || b.watchCount - a.watchCount || a.user.name.localeCompare(b.user.name, 'fr') || a.user.id.localeCompare(b.user.id));
    return { period: period(scope, timezone), activeUserCount: totals.filter((row) => row.watchCount > 0).length, items };
  }

  async sessionBreakdown(scope: StatsScope & { by: 'client' | 'playMethod'; limit: number }): Promise<SessionBreakdownResponse> {
    const timezone = await this.timezone();
    return { period: period(scope, timezone), items: await this.repository.sessionBreakdown(await this.filterOf(scope), scope.by, scope.limit) };
  }

  async timeseries(scope: StatsScope & { granularity: StatsGranularity; groupBy: StatsGroupBy }): Promise<TimeseriesResponse> {
    const timezone = await this.timezone();
    const { periods, filterScope, period } = scope.granularity === 'hour' ? this.hourRange(scope, timezone) : this.dateRange(scope, timezone);
    if (periods.length > MAX_TIMESERIES_PERIODS) {
      throw new StatsRangeError('stats.tooManyPeriods', { periods: periods.length, max: MAX_TIMESERIES_PERIODS });
    }
    const rows = await this.repository.timeseries(await this.filterOf(filterScope), scope.granularity, scope.groupBy);

    const index = new Map(periods.map((key, position) => [key, position]));
    const groups = new Map<string | null, { watchCount: number; totalPlayMs: number }[]>();
    if (scope.groupBy === 'none') groups.set('all', periods.map(() => ({ watchCount: 0, totalPlayMs: 0 })));
    for (const row of rows) {
      const position = index.get(row.period);
      if (position === undefined) continue;
      let values = groups.get(row.group);
      if (!values) {
        values = periods.map(() => ({ watchCount: 0, totalPlayMs: 0 }));
        groups.set(row.group, values);
      }
      values[position] = { watchCount: row.watchCount, totalPlayMs: row.totalPlayMs };
    }

    const labels = await this.groupLabels(scope.groupBy, [...groups.keys()]);
    const series = [...groups.entries()]
      .map(([key, values]) => ({ key, label: labels.get(key) ?? String(key), values }))
      .sort((a, b) => sumWatches(b.values) - sumWatches(a.values) || a.label.localeCompare(b.label, 'fr'));
    return { period, granularity: scope.granularity, groupBy: scope.groupBy, periods, series };
  }

  /** Périodes par date : défauts de 30 jours, 12 semaines, 12 mois ou 5 ans jusqu'à aujourd'hui. */
  private dateRange(scope: StatsScope & { granularity: StatsGranularity }, timezone: string) {
    const granularity = scope.granularity === 'hour' ? 'day' : scope.granularity;
    const to = scope.to ?? localToday(this.now(), timezone);
    // Avec `since` seul, la première date est celle de cet instant.
    const from = scope.from ?? (scope.since ? localParts(new Date(scope.since), timezone).date : defaultFrom(to, granularity));
    if (from > to) throw new StatsRangeError('stats.fromAfterTo');
    return {
      periods: enumeratePeriods(from, to, granularity),
      filterScope: { ...scope, from, to },
      period: { from, to, since: scope.since ?? null, timezone },
    };
  }

  /** Périodes par heure locale : de `since` (ou de `from` à minuit, sinon les 24 dernières heures) à maintenant (ou à la fin de `to`). */
  private hourRange(scope: StatsScope, timezone: string) {
    const now = this.now();
    const until = scope.to ? new Date(zonedTimeToUtc(addDays(scope.to, 1), 0, timezone).getTime() - 1) : now;
    const since = scope.since ? new Date(scope.since) : scope.from ? zonedTimeToUtc(scope.from, 0, timezone) : new Date(now.getTime() - 24 * 3_600_000);
    if (since.getTime() > until.getTime()) throw new StatsRangeError('stats.sinceAfterEnd');
    return {
      periods: enumerateHours(since, until, timezone),
      filterScope: { ...scope, since: since.toISOString() },
      period: { from: scope.from ?? null, to: scope.to ?? null, since: since.toISOString(), timezone },
    };
  }

  async heatmap(scope: StatsScope): Promise<HeatmapResponse> {
    const timezone = await this.timezone();
    const rows = await this.repository.heatmap(await this.filterOf(scope));
    const found = new Map(rows.map((row) => [`${row.dow}-${row.hour}`, row]));
    const cells: HeatmapResponse['cells'] = [];
    for (let dow = 1; dow <= 7; dow += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        const row = found.get(`${dow}-${hour}`);
        cells.push({ dow, hour, watchCount: row?.watchCount ?? 0, totalPlayMs: row?.totalPlayMs ?? 0 });
      }
    }
    return { period: period(scope, timezone), cells };
  }

  async compare(scope: StatsScope & { from: string; to: string; previousFrom?: string; previousTo?: string }): Promise<CompareResponse> {
    const timezone = await this.timezone();
    if (scope.from > scope.to) throw new StatsRangeError('stats.fromAfterTo');
    const length = daysBetweenInclusive(scope.from, scope.to);
    const previousTo = scope.previousTo ?? addDays(scope.from, -1);
    const previousFrom = scope.previousFrom ?? addDays(previousTo, -(length - 1));
    if (previousFrom > previousTo) throw new StatsRangeError('stats.previousFromAfterPreviousTo');
    const [current, previous] = await Promise.all([
      this.repository.totals(await this.filterOf(scope)),
      this.repository.totals(await this.filterOf({ ...scope, from: previousFrom, to: previousTo })),
    ]);
    return {
      current: { period: { from: scope.from, to: scope.to, since: null, timezone }, totals: toTotals(current) },
      previous: { period: { from: previousFrom, to: previousTo, since: null, timezone }, totals: toTotals(previous) },
      change: {
        watchCount: change(current.watchCount, previous.watchCount),
        totalPlayMs: change(current.totalPlayMs, previous.totalPlayMs),
        userCount: change(current.userCount, previous.userCount),
        completedCount: change(current.completedCount, previous.completedCount),
      },
    };
  }

  async genres(scope: StatsScope & { limit: number }): Promise<GenresResponse> {
    const timezone = await this.timezone();
    const rows = await this.repository.genreSources(await this.filterOf(scope));
    const tally = new Map<string, { watchCount: number; totalPlayMs: number }>();
    const withoutGenre = { watchCount: 0, totalPlayMs: 0 };
    for (const row of rows) {
      const genres = parseGenres(row.genres);
      if (genres.length === 0) {
        withoutGenre.watchCount += row.watchCount;
        withoutGenre.totalPlayMs += row.totalPlayMs;
        continue;
      }
      for (const genre of genres) {
        const entry = tally.get(genre) ?? { watchCount: 0, totalPlayMs: 0 };
        entry.watchCount += row.watchCount;
        entry.totalPlayMs += row.totalPlayMs;
        tally.set(genre, entry);
      }
    }
    const items = [...tally.entries()]
      .map(([genre, counts]) => ({ genre, ...counts }))
      .sort((a, b) => b.watchCount - a.watchCount || b.totalPlayMs - a.totalPlayMs || a.genre.localeCompare(b.genre, 'fr'))
      .slice(0, scope.limit);
    return { period: period(scope, timezone), items, withoutGenre };
  }

  async userStats(userId: string): Promise<UserStatsResponse | null> {
    const [user] = await this.repository.findUsers([userId]);
    if (!user) return null;
    return { user, ...(await this.entityStats({ userId })) };
  }

  async itemStats(itemId: string): Promise<ItemStatsResponse | null> {
    const [item] = await this.repository.findMedia([itemId]);
    if (!item) return null;
    const filter: WatchFilter =
      item.type === 'Series' ? { seriesId: item.id } : item.type === 'Season' ? { seasonId: item.id } : { itemId: item.id };
    return { media: toMediaRef(item, item.id), ...(await this.entityStats(filter)) };
  }

  async libraryStats(libraryId: string): Promise<LibraryStatsResponse | null> {
    const [library] = await this.repository.findLibraries([libraryId]);
    if (!library) return null;
    const [stats, contents] = await Promise.all([this.entityStats({ libraryId }), this.repository.libraryContents([libraryId])]);
    return { library, itemCounts: contents.get(libraryId)?.itemCounts ?? {}, sizeBytes: contents.get(libraryId)?.sizeBytes ?? 0, ...stats };
  }

  private async entityStats(filter: WatchFilter): Promise<EntityStatsDto> {
    const timezone = await this.timezone();
    const today = localToday(this.now(), timezone);
    const [totals, windows] = await Promise.all([
      this.repository.totals(filter),
      this.repository.totalsSince(filter, [
        { key: 'today', from: today },
        { key: 'last7Days', from: addDays(today, -6) },
        { key: 'last30Days', from: addDays(today, -29) },
      ]),
    ]);
    return {
      timezone,
      totals: toTotals(totals),
      windows: [
        ...windows.map((window) => ({ ...window, key: window.key as 'today' | 'last7Days' | 'last30Days' })),
        { key: 'all', watchCount: totals.watchCount, totalPlayMs: totals.totalPlayMs },
      ],
    };
  }

  private async groupLabels(groupBy: StatsGroupBy, keys: (string | null)[]): Promise<Map<string | null, string>> {
    const ids = keys.filter((key): key is string => key !== null);
    switch (groupBy) {
      case 'none':
        return new Map([['all', 'Total']]);
      case 'mediaType':
        return new Map(ids.map((key) => [key, MEDIA_TYPE_LABELS[key] ?? key]));
      case 'library': {
        const libraries = await this.repository.findLibraries(ids);
        return new Map<string | null, string>([[null, UNKNOWN_LIBRARY], ...libraries.map((library): [string, string] => [library.id, library.name])]);
      }
      case 'user': {
        const users = await this.repository.findUsers(ids);
        return new Map(users.map((user) => [user.id, user.name]));
      }
    }
  }


  /**
   * Filtre des visionnages. `itemId` désigne un film, un épisode, une saison ou une série : la
   * fiche du catalogue dit lequel (un identifiant inconnu ne donne aucun visionnage).
   */
  private async filterOf(scope: StatsScope): Promise<WatchFilter> {
    const filter = toFilter(scope);
    if (scope.itemId === undefined) return filter;
    const [item] = await this.repository.findMedia([scope.itemId]);
    if (item?.type === 'Series') filter.seriesId = scope.itemId;
    else if (item?.type === 'Season') filter.seasonId = scope.itemId;
    else filter.itemId = scope.itemId;
    return filter;
  }
  private async timezone(): Promise<string> {
    return (await this.settings.get()).timezone;
  }
}

function toFilter(scope: StatsScope): WatchFilter {
  const filter: WatchFilter = {};
  if (scope.from !== undefined) filter.from = scope.from;
  if (scope.to !== undefined) filter.to = scope.to;
  if (scope.userId !== undefined) filter.userId = scope.userId;
  if (scope.libraryId !== undefined) filter.libraryId = scope.libraryId;
  if (scope.mediaType !== undefined) filter.mediaType = scope.mediaType;
  if (scope.since !== undefined) filter.since = new Date(scope.since);
  return filter;
}

function period(scope: StatsScope, timezone: string): StatsPeriodDto {
  return { from: scope.from ?? null, to: scope.to ?? null, since: scope.since ?? null, timezone };
}

/** Début par défaut d'une série temporelle : 30 jours, 12 semaines, 12 mois ou 5 ans jusqu'à `to`. */
function defaultFrom(to: string, granularity: Exclude<StatsGranularity, 'hour'>): string {
  switch (granularity) {
    case 'day':
      return addDays(to, -29);
    case 'week':
      return addDays(to, -7 * 11);
    case 'month':
      return addMonthsToMonthStart(to, -11);
    case 'year':
      return `${String(Number(to.slice(0, 4)) - 4).padStart(4, '0')}-01-01`;
  }
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);
const sumWatches = (values: readonly { watchCount: number }[]) => values.reduce((total, value) => total + value.watchCount, 0);

/** Évolution en % arrondie au dixième ; `null` si la période de référence est vide. */
function change(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function toTotals(row: TotalsRow): StatsTotalsDto {
  return {
    watchCount: row.watchCount,
    totalPlayMs: row.totalPlayMs,
    completedCount: row.completedCount,
    userCount: row.userCount,
    itemCount: row.itemCount,
    firstWatchedAt: iso(row.firstStartedAt),
    lastWatchedAt: iso(row.lastEndedAt),
  };
}

export function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function parseGenres(text: string | null): string[] {
  const value = parseJson(text);
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((genre): genre is string => typeof genre === 'string' && genre.trim() !== '').map((genre) => genre.trim()))];
}

export function toMediaRef(item: MediaInfoRow | undefined, id: string): StatsMediaRefDto {
  if (!item) {
    return { id, name: PLACEHOLDER_NAMES.media, type: 'Other', seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: null, primaryImageTag: null, primaryBlurhash: null, isPlaceholder: true, archived: false };
  }
  const tags = parseJson(item.imageTags);
  const primary = typeof tags === 'object' && tags !== null && 'Primary' in tags && typeof tags.Primary === 'string' ? tags.Primary : null;
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    seriesId: item.seriesId,
    indexNumber: item.indexNumber,
    parentIndexNumber: item.parentIndexNumber,
    productionYear: item.productionYear,
    primaryImageTag: primary,
    primaryBlurhash: item.primaryBlurhash,
    isPlaceholder: item.isPlaceholder,
    archived: item.archived,
  };
}

