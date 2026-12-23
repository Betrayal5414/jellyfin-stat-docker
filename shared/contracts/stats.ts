/**
 * Contrats de l'API des statistiques (types uniquement).
 *
 * Règles communes :
 * - les statistiques ne comptent que les **visionnages retenus** (durée jouée ≥ durée minimale) ;
 *   une lecture plus courte reste dans l'historique ;
 * - un visionnage regroupe les reprises d'un même média par un même utilisateur ;
 * - un visionnage est daté par son **début**, dans le fuseau horaire des statistiques ;
 * - `from` et `to` sont des dates locales `AAAA-MM-JJ`, bornes incluses ; absentes = sans limite ;
 * - `since` est un instant ISO 8601 : seuls les visionnages commencés depuis comptent (24 h glissantes) ;
 * - les durées sont en millisecondes, les instants en ISO 8601 UTC.
 */

// --- Paramètres --------------------------------------------------------------------------

export interface StatsSettingsDto {
  /** Durée jouée minimale pour qu'un visionnage soit retenu (secondes, 0 à 3600). Défaut : 30. */
  minPlaySeconds: number;
  /** Seuil « terminé » (%, 1 à 100). Défaut : 90. */
  completionPercent: number;
  /**
   * Générique : un média est aussi « terminé » s'il en reste au plus cette durée (minutes, 0 à 30 ;
   * 0 = règle désactivée), à condition d'en avoir vu au moins 75 %. Défaut : 10.
   */
  completionRemainingMinutes: number;
  /** Écart maximal entre deux sessions regroupées en un visionnage (heures, 0 à 168 ; 0 = jamais). Défaut : 4. */
  resumeWindowHours: number;
  /**
   * Reprise par position : au-delà de la fenêtre, une lecture qui démarre à au moins ce pourcentage
   * du média (1 à 50) reprend le visionnage non terminé précédent. Défaut : 5.
   */
  resumeMinPercent: number;
  /** Délai maximal d'une reprise par position (jours, 0 à 365 ; 0 = jamais). Défaut : 30. */
  resumeMaxDays: number;
  /**
   * Date d'un visionnage : `end` (fin de sa dernière lecture, défaut) ou `start` (début de sa
   * première). Elle date les statistiques (jour, heure, période) et l'historique (date, tri).
   */
  watchDate: 'start' | 'end';
  /** Fuseau horaire IANA. Défaut : Europe/Paris. */
  timezone: string;
  /** Augmente à chaque modification. */
  version: number;
}

export interface StatsStateDto {
  /** Visionnages calculés (retenus ou non). */
  watchCount: number;
  /** Visionnages calculés avec d'anciens paramètres (reconstruction à venir ou en cours). */
  outdatedCount: number;
  /** Sessions terminées pas encore prises en compte (actualisation chaque minute). */
  pendingSessionCount: number;
  rebuildRunning: boolean;
  rebuildQueued: boolean;
}

export interface StatsSettingsResponse {
  settings: StatsSettingsDto;
  state: StatsStateDto;
}

/** Champs absents : valeur conservée. */
export type UpdateStatsSettingsRequest = Partial<Omit<StatsSettingsDto, 'version'>>;

export interface UpdateStatsSettingsResponse extends StatsSettingsResponse {
  /** Vrai si un paramètre a changé : la reconstruction des statistiques est lancée. */
  rebuildRequested: boolean;
}

// --- Éléments communs ----------------------------------------------------------------------

export type StatsMediaType = 'Movie' | 'Episode';

export interface StatsPeriodDto {
  from: string | null;
  to: string | null;
  /** Instant ISO 8601 de début (24 h glissantes), ou `null`. */
  since: string | null;
  timezone: string;
}

export interface StatsCountDto {
  watchCount: number;
  totalPlayMs: number;
}

export interface StatsTotalsDto extends StatsCountDto {
  /** Visionnages retenus ayant atteint le seuil « terminé ». */
  completedCount: number;
  userCount: number;
  /** Médias distincts (épisodes et films). */
  itemCount: number;
  firstWatchedAt: string | null;
  lastWatchedAt: string | null;
}

export interface StatsMediaRefDto {
  id: string;
  name: string;
  /** `Movie`, `Series`, `Season`, `Episode` ou `Other`. */
  type: string;
  seriesId: string | null;
  indexNumber: number | null;
  parentIndexNumber: number | null;
  productionYear: number | null;
  primaryImageTag: string | null;
  /** Aperçu flou de l'affiche (blurhash Jellyfin). */
  primaryBlurhash: string | null;
  /** Connu seulement par l'historique (supprimé de Jellyfin, ou importé sans fiche). */
  isPlaceholder: boolean;
  archived: boolean;
}

export interface StatsUserRefDto {
  id: string;
  name: string;
  primaryImageTag: string | null;
  archived: boolean;
}

// --- Vue d'ensemble ----------------------------------------------------------------------

/**
 * Part d'une bibliothèque dans la vue d'ensemble. `libraryId` vaut `null` pour les visionnages dont la
 * bibliothèque est inconnue (médias supprimés de Jellyfin, connus seulement par l'import Jellystat).
 */
export interface LibraryShareDto extends StatsCountDto {
  libraryId: string | null;
  name: string;
}

/** GET /stats/overview?from&to&userId&libraryId&mediaType */
export interface StatsOverviewResponse {
  period: StatsPeriodDto;
  totals: StatsTotalsDto;
  byMediaType: (StatsCountDto & { mediaType: string })[];
  /** Du plus grand temps de visionnage au plus petit ; « Bibliothèque inconnue » toujours en dernier. */
  byLibrary: LibraryShareDto[];
}

// --- Classements -------------------------------------------------------------------------

export type StatsRankingSort = 'plays' | 'duration';

/**
 * GET /stats/top-media?from&to&userId&libraryId&type&sort&limit
 * `type` : `Movie` (films), `Series` (épisodes regroupés par série), `Episode` (épisodes) ;
 * absent : films et séries mélangés.
 */
export type TopMediaType = 'Movie' | 'Series' | 'Episode';

export interface TopMediaEntryDto extends StatsCountDto {
  media: StatsMediaRefDto;
  completedCount: number;
  userCount: number;
  lastWatchedAt: string | null;
}

export interface TopMediaResponse {
  period: StatsPeriodDto;
  items: TopMediaEntryDto[];
}

/** GET /stats/top-users?from&to&libraryId&mediaType&sort&limit */
export interface TopUserEntryDto extends StatsCountDto {
  user: StatsUserRefDto;
  completedCount: number;
  itemCount: number;
  lastWatchedAt: string | null;
}

export interface TopUsersResponse {
  period: StatsPeriodDto;
  items: TopUserEntryDto[];
}

/**
 * Répartition des **sessions** des visionnages retenus (un visionnage repris sur deux appareils
 * compte une session pour chacun). `key` vaut `null` si l'information est inconnue (import, rattrapage).
 */
export interface SessionBreakdownEntryDto {
  key: string | null;
  sessionCount: number;
  totalPlayMs: number;
  userCount: number;
}

/** GET /stats/top-clients et GET /stats/play-methods (?from&to&userId&libraryId&mediaType&limit) */
export interface SessionBreakdownResponse {
  period: StatsPeriodDto;
  items: SessionBreakdownEntryDto[];
}

// --- Séries temporelles, carte de chaleur, comparaison, genres ------------------------------

export type StatsGranularity = 'hour' | 'day' | 'week' | 'month' | 'year';
export type StatsGroupBy = 'none' | 'library' | 'mediaType' | 'user';

export interface TimeseriesSeriesDto {
  /** Identifiant du groupe (bibliothèque, type, utilisateur ; `all` sans regroupement ; `null` = inconnu). */
  key: string | null;
  label: string;
  /** Une valeur par période, dans l'ordre de `periods` (zéro si aucun visionnage). */
  values: StatsCountDto[];
}

/**
 * GET /stats/timeseries?granularity&groupBy&from&to&since&userId&libraryId&mediaType
 * Périodes : `AAAA-MM-JJTHH` (heure locale), `AAAA-MM-JJ`, `AAAA-Wss` (semaine ISO), `AAAA-MM` ou
 * `AAAA`. Toutes les périodes de l'intervalle sont présentes, même vides. Par défaut : 24 heures,
 * 30 jours, 12 semaines, 12 mois ou 5 ans jusqu'à maintenant.
 */
export interface TimeseriesResponse {
  period: StatsPeriodDto;
  granularity: StatsGranularity;
  groupBy: StatsGroupBy;
  periods: string[];
  series: TimeseriesSeriesDto[];
}

export interface HeatmapCellDto extends StatsCountDto {
  /** 1 = lundi … 7 = dimanche. */
  dow: number;
  /** 0 à 23 (heure locale de début du visionnage). */
  hour: number;
}

/** GET /stats/heatmap?from&to&userId&libraryId&mediaType : toujours 168 cases (7 × 24). */
export interface HeatmapResponse {
  period: StatsPeriodDto;
  cells: HeatmapCellDto[];
}

export interface StatsComparedPeriodDto {
  period: StatsPeriodDto;
  totals: StatsTotalsDto;
}

/**
 * GET /stats/compare?from&to&previousFrom&previousTo&userId&libraryId&mediaType
 * Sans `previousFrom`/`previousTo` : période de même durée juste avant `from`.
 * `change` : évolution en % par rapport à la période précédente (`null` si elle est vide).
 */
export interface CompareResponse {
  current: StatsComparedPeriodDto;
  previous: StatsComparedPeriodDto;
  change: { watchCount: number | null; totalPlayMs: number | null; userCount: number | null; completedCount: number | null };
}

export interface GenreEntryDto extends StatsCountDto {
  genre: string;
}

/**
 * GET /stats/genres?from&to&userId&libraryId&mediaType&limit
 * Un épisode prend les genres de sa série. Un visionnage compte dans chacun de ses genres : la somme
 * des genres dépasse donc le total.
 */
export interface GenresResponse {
  period: StatsPeriodDto;
  items: GenreEntryDto[];
  withoutGenre: StatsCountDto;
}

// --- Catalogue : ajouts récents ----------------------------------------------------------------

/** Film ou épisode récemment ajouté à Jellyfin. */
export interface RecentlyAddedItemDto {
  id: string;
  name: string;
  type: 'Movie' | 'Episode';
  /** Numéro d'épisode et de saison (épisodes). */
  indexNumber: number | null;
  parentIndexNumber: number | null;
  productionYear: number | null;
  /** Date d'ajout à Jellyfin (ISO 8601 UTC). */
  dateCreated: string;
  libraryId: string | null;
  primaryImageTag: string | null;
  primaryBlurhash: string | null;
  /** Série de l'épisode (son affiche convient mieux qu'une vignette d'épisode). */
  series: { id: string; name: string; primaryImageTag: string | null; primaryBlurhash: string | null } | null;
}

/** GET /items/recently-added?limit&type&libraryId (du plus récent au plus ancien ; 12 par défaut, 50 au plus). */
export interface RecentlyAddedResponse {
  items: RecentlyAddedItemDto[];
}

// --- Catalogue : bibliothèques -----------------------------------------------------------------

/** Bibliothèque Jellyfin, avec ses chiffres sur la période (toutes périodes confondues par défaut) et son contenu. */
export interface LibraryDto {
  id: string;
  name: string;
  /** Type Jellyfin : `movies`, `tvshows`, `homevideos`, `books`, `playlists`… (`null` si inconnu). */
  collectionType: string | null;
  primaryImageTag: string | null;
  isTracked: boolean;
  archived: boolean;
  /** Visionnages comptés sur la période. */
  watchCount: number;
  totalPlayMs: number;
  userCount: number;
  lastWatchedAt: string | null;
  /** Titre du dernier visionnage de la période : le film, ou la série d'un épisode. */
  lastWatchedTitle: string | null;
  /** Médias non archivés par type (`Movie`, `Series`, `Season`, `Episode`…). */
  itemCounts: Record<string, number>;
  /** Taille des fichiers non archivés (octets). */
  sizeBytes: number;
  /** Durée du contenu : somme des durées des films et des épisodes non archivés (ms). */
  contentRuntimeMs: number;
}

/**
 * GET /libraries?from&to&since : toutes les bibliothèques connues, par nom. Les chiffres suivent la
 * période (toutes périodes confondues sans filtre). Leur somme, plus la « Bibliothèque inconnue » de
 * /stats/overview, est égale au total.
 */
export interface LibraryListResponse {
  period: StatsPeriodDto;
  items: LibraryDto[];
}

// --- Statistiques d'un utilisateur, d'un média, d'une bibliothèque --------------------------

export type StatsWindowKey = 'today' | 'last7Days' | 'last30Days' | 'all';

export interface StatsWindowDto extends StatsCountDto {
  key: StatsWindowKey;
}

export interface EntityStatsDto {
  timezone: string;
  totals: StatsTotalsDto;
  /** Aujourd'hui, 7 derniers jours, 30 derniers jours (jour en cours compris), depuis toujours. */
  windows: StatsWindowDto[];
}

/** Fiche d'un utilisateur : identité et état vis-à-vis des statistiques. */
export type StatsUserDetailDto = StatsUserRefDto & { isAdministrator: boolean; excludedFromStats: boolean };

/** GET /users/:id/stats */
export interface UserStatsResponse extends EntityStatsDto {
  user: StatsUserDetailDto;
}

// --- Liste des utilisateurs ----------------------------------------------------------------

/**
 * Rang d'un utilisateur sur la période (1 = premier), parmi les utilisateurs ayant au moins un
 * visionnage compté. Ex aequo : même rang, le suivant est décalé (1, 1, 3). `null` sans visionnage.
 */
export interface UserRankDto {
  /** Par temps de visionnage. */
  duration: number | null;
  /** Par nombre de visionnages. */
  plays: number | null;
}

export interface UserListEntryDto extends StatsCountDto {
  user: StatsUserDetailDto;
  completedCount: number;
  /** Médias distincts (films et épisodes). */
  itemCount: number;
  /** Fin du dernier visionnage compté sur la période. */
  lastWatchedAt: string | null;
  rank: UserRankDto;
}

/**
 * GET /users?from&to&since&libraryId&mediaType : **tous** les utilisateurs connus (archivés et exclus
 * compris), avec leurs chiffres sur la période (zéro s'ils n'ont rien regardé). Ordre : temps de
 * visionnage décroissant, puis nom. La somme des chiffres est égale à celle de /stats/overview.
 */
export interface UserListResponse {
  period: StatsPeriodDto;
  /** Utilisateurs ayant au moins un visionnage compté sur la période (= `totals.userCount` de la vue d'ensemble). */
  activeUserCount: number;
  items: UserListEntryDto[];
}

/** GET /items/:id/stats : film, épisode, saison (ses épisodes) ou série (ses épisodes). */
export interface ItemStatsResponse extends EntityStatsDto {
  media: StatsMediaRefDto;
}

/** GET /libraries/:id/stats */
export interface LibraryStatsResponse extends EntityStatsDto {
  library: { id: string; name: string; collectionType: string | null; isTracked: boolean; archived: boolean };
  /** Médias non archivés par type (`Movie`, `Series`, `Season`, `Episode`…). */
  itemCounts: Record<string, number>;
  /** Taille des fichiers non archivés (octets). */
  sizeBytes: number;
}
