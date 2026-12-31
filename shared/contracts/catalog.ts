/**
 * Contrats du catalogue : films et séries (phase 16). Types uniquement.
 * Les chiffres suivent les mêmes règles que les statistiques (visionnages comptés seulement).
 */
import type { StatsCountDto, StatsMediaRefDto, StatsPeriodDto, StatsUserRefDto } from './stats.js';

// --- Catalogue (grille d'affiches) -------------------------------------------------------------

/** Tri du catalogue. Ordre par défaut : croissant pour `title`, décroissant pour les autres. */
export type CatalogSort = 'title' | 'plays' | 'duration' | 'added' | 'year' | 'lastWatched';

export interface CatalogEntryDto extends StatsCountDto {
  media: StatsMediaRefDto;
  /**
   * Date d'ajout à Jellyfin ; pour une série, celle de son dernier épisode présent si elle est plus
   * récente (`null` pour un média connu seulement par l'historique).
   */
  dateCreated: string | null;
  /** Spectateurs distincts sur la période. */
  userCount: number;
  lastWatchedAt: string | null;
}

/**
 * GET /items?type&q&libraryId&includeDeleted&sort&order&limit&offset&from&to&since
 * `type` : `Movie` (films) ou `Series` (séries ; leurs chiffres sont ceux de leurs épisodes).
 * Les médias supprimés de Jellyfin (archivés, ou connus seulement par l'historique) sont exclus
 * sauf avec `includeDeleted=true`. Les chiffres portent sur la période (`from`, `to`, `since`).
 */
export interface CatalogResponse {
  period: StatsPeriodDto;
  total: number;
  items: CatalogEntryDto[];
}

// --- Médias non regardés -------------------------------------------------------------------------

export type UnwatchedSort = 'title' | 'added' | 'lastWatched' | 'size';

export interface UnwatchedMediaDto {
  /** Film ou série. */
  media: StatsMediaRefDto;
  libraryName: string;
  /** Saisons présentes d'une série ; `null` pour un film. */
  seasonCount: number | null;
  /** Taille des fichiers (tous les épisodes pour une série) ; `null` si inconnue. */
  sizeBytes: number | null;
  /** Date d'ajout ; pour une série, celle de son dernier épisode présent. */
  dateCreated: string | null;
  /** Dernier visionnage, par n'importe quel utilisateur ; `null` : jamais regardé. */
  lastWatchedAt: string | null;
}

/**
 * GET /items/unwatched?type&libraryId&unwatchedMonths&addedMonths&sort&order&limit&offset
 * Films et séries présents dans Jellyfin que personne n'a regardés (`unwatchedMonths=0`), ou plus depuis
 * `unwatchedMonths` mois. Les lectures des utilisateurs exclus des statistiques comptent ici.
 */
export interface UnwatchedMediaResponse {
  total: number;
  /** Chiffres de toute la liste (pas seulement de la page). */
  summary: {
    movieCount: number;
    seriesCount: number;
    sizeBytes: number;
    /** Taille du plus gros média de la liste. */
    largestSizeBytes: number;
    /** Taille de tous les médias du même type et de la même bibliothèque, regardés ou non. */
    scopeSizeBytes: number;
  };
  items: UnwatchedMediaDto[];
}

// --- Fiche d'un média ----------------------------------------------------------------------------

/** Piste d'un fichier, telle que décrite par Jellyfin. */
export interface MediaStreamDto {
  /** `Video`, `Audio`, `Subtitle`… */
  type: string;
  /** Libellé Jellyfin (ex. « 1080p HEVC SDR », « VFF - French - AAC - 5.1 »). */
  title: string;
  language: string | null;
  codec: string | null;
  isDefault: boolean;
  isExternal: boolean;
  /** Plage dynamique d'une piste vidéo (`SDR`, `HDR10`, `HDR10Plus`, `DOVI`, `DOVIWithHDR10`…) ; `null` sinon ou si inconnue. */
  videoRange: string | null;
  /** Nombre de canaux d'une piste audio (2 : stéréo, 6 : 5.1…) ; `null` sinon ou si inconnu. */
  channels: number | null;
}

/** Fichier d'un film ou d'un épisode. Le chemin complet n'est jamais exposé : seulement le nom. */
export interface MediaFileDto {
  fileName: string | null;
  sizeBytes: number | null;
  /** Débit total (bit/s). */
  bitrate: number | null;
  container: string | null;
  width: number | null;
  height: number | null;
  streams: MediaStreamDto[];
}

/** GET /items/:id : fiche d'un film, d'une série, d'une saison ou d'un épisode. */
export interface ItemDetailResponse {
  media: StatsMediaRefDto;
  runtimeTicks: number | null;
  premiereDate: string | null;
  endDate: string | null;
  dateCreated: string | null;
  communityRating: number | null;
  officialRating: string | null;
  /** Série : `Continuing` (en cours) ou `Ended` (terminée). */
  status: string | null;
  genres: string[];
  /** Étiquette du premier fond d'écran (`null` : pas de fond). */
  backdropImageTag: string | null;
  library: { id: string; name: string } | null;
  /** Série d'une saison ou d'un épisode. */
  series: { id: string; name: string } | null;
  /** Film ou épisode : son fichier (`null` si inconnu). */
  file: MediaFileDto | null;
  /** Série ou saison : contenu non archivé et taille de ses fichiers. */
  content: { seasonCount: number; episodeCount: number; sizeBytes: number } | null;
  /**
   * Fiche supprimée de Jellyfin puis recréée : la fiche qui la remplace, où ses lectures ont été
   * déplacées (`seriesId` : série de l'épisode qui remplace). `null` sinon.
   */
  replacedBy: { id: string; name: string; type: string; seriesId: string | null } | null;
}

/** `POST /items/:id/merge` : rattache une série ou un film supprimé à la fiche active qui le remplace. */
export interface MergeItemRequest {
  targetId: string;
}

export interface MergeItemResponse {
  /** Lectures déplacées vers la nouvelle fiche. */
  movedSessions: number;
  /** Lectures restées sur l'ancienne fiche (épisodes sans équivalent dans la nouvelle série). */
  unmatchedSessions: number;
}

// --- Épisodes et progression d'une série ---------------------------------------------------------

export interface EpisodeEntryDto extends StatsCountDto {
  id: string;
  name: string;
  indexNumber: number | null;
  parentIndexNumber: number | null;
  runtimeTicks: number | null;
  premiereDate: string | null;
  isPlaceholder: boolean;
  archived: boolean;
  userCount: number;
  lastWatchedAt: string | null;
}

export interface SeasonEntryDto {
  /** Saison du catalogue (`null` : épisodes sans saison connue). */
  id: string | null;
  name: string;
  /** Nom calculé faute de nom dans Jellyfin (en anglais) : `season` (« Season N »), `otherEpisodes`. */
  placeholder?: 'season' | 'otherEpisodes';
  indexNumber: number | null;
  episodes: EpisodeEntryDto[];
}

/** Progression d'un utilisateur dans une série (toutes périodes confondues). */
export interface SeriesProgressDto {
  user: StatsUserRefDto;
  /** Épisodes distincts ayant au moins un visionnage compté. */
  watchedEpisodes: number;
  /** Épisodes distincts terminés (seuil « terminé » des statistiques). */
  completedEpisodes: number;
  totalPlayMs: number;
  /** Dernier épisode commencé. */
  lastEpisode: { id: string; name: string; indexNumber: number | null; parentIndexNumber: number | null } | null;
  lastWatchedAt: string | null;
}

/**
 * GET /items/:id/episodes (série) : saisons et épisodes avec leurs chiffres, puis la progression de
 * chaque utilisateur. Chiffres de toutes les périodes. Épisodes supprimés compris (signalés).
 */
export interface SeriesEpisodesResponse {
  /** Épisodes présents dans Jellyfin (ni archivés ni connus seulement par l'historique). */
  episodeCount: number;
  seasons: SeasonEntryDto[];
  /** Du plus grand nombre d'épisodes vus au plus petit. */
  progress: SeriesProgressDto[];
}
