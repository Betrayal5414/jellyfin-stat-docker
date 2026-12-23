/**
 * Contrat commun aux sources de données « serveur multimédia » : Jellyfin (production) et
 * démonstration (développement sans Jellyfin). Le reste du backend ne dépend que de ces types :
 * une autre source (ex. Seerr, plus tard) s'ajoute sans toucher à la synchronisation existante.
 *
 * Identifiants normalisés : 32 caractères hexadécimaux en minuscules. Durées et positions en ticks
 * (1 s = 10 000 000 ticks). Dates en objets Date (UTC).
 */

export interface MediaServerInfo {
  serverId: string;
  serverName: string;
  version: string;
  productName: string | null;
}

export interface MediaServerUser {
  id: string;
  name: string;
  primaryImageTag: string | null;
  isAdministrator: boolean;
  isDisabled: boolean;
  isHidden: boolean;
  lastLoginAt: Date | null;
  lastActivityAt: Date | null;
}

export interface MediaServerLibrary {
  id: string;
  name: string;
  /** movies, tvshows, music, homevideos, boxsets… (`null` si non précisé). */
  collectionType: string | null;
  primaryImageTag: string | null;
}

export const SYNCED_ITEM_TYPES = ['Movie', 'Series', 'Season', 'Episode'] as const;
export type MediaItemKind = (typeof SYNCED_ITEM_TYPES)[number];

export interface MediaServerFile {
  path: string | null;
  sizeBytes: number | null;
  bitrate: number | null;
  container: string | null;
  mediaStreams: unknown[];
}

export interface MediaServerItem {
  id: string;
  type: MediaItemKind;
  name: string;
  sortName: string | null;
  /** Bibliothèque ou dossier parent direct, selon Jellyfin. */
  parentId: string | null;
  seriesId: string | null;
  seasonId: string | null;
  seriesName: string | null;
  seasonName: string | null;
  indexNumber: number | null;
  parentIndexNumber: number | null;
  runtimeTicks: number | null;
  productionYear: number | null;
  premiereDate: Date | null;
  endDate: Date | null;
  dateCreated: Date | null;
  communityRating: number | null;
  officialRating: string | null;
  status: string | null;
  genres: string[];
  /** Type d'image (Primary, Logo, Thumb…) → tag de cache. */
  imageTags: Record<string, string>;
  backdropImageTags: string[];
  primaryBlurhash: string | null;
  /** Identifiants des bases de métadonnées (`ProviderIds` de Jellyfin), `null` si inconnus. */
  providerIds: MediaProviderIds;
  file: MediaServerFile | null;
}

export interface MediaProviderIds {
  imdb: string | null;
  tmdb: string | null;
  tvdb: string | null;
}

export interface ItemsQuery {
  libraryId: string;
  /** Types demandés (par défaut : tous les types synchronisés). */
  types?: readonly MediaItemKind[];
  startIndex: number;
  limit: number;
  /** Éléments créés ou modifiés depuis cette date (synchronisation incrémentale). */
  minDateLastSaved?: Date;
}

export interface ItemsPage {
  items: MediaServerItem[];
  totalRecordCount: number;
  startIndex: number;
}

export interface MediaServerNowPlaying {
  itemId: string;
  itemType: string;
  name: string;
  seriesId: string | null;
  seasonId: string | null;
  seriesName: string | null;
  seasonName: string | null;
  /** Numéro d'épisode (IndexNumber) et de saison (ParentIndexNumber), pour un épisode. */
  indexNumber: number | null;
  parentIndexNumber: number | null;
  productionYear: number | null;
  runtimeTicks: number | null;
}

export interface MediaServerPlayState {
  positionTicks: number | null;
  isPaused: boolean;
  playMethod: string | null;
}

export interface MediaServerSession {
  id: string;
  userId: string | null;
  userName: string | null;
  client: string | null;
  deviceId: string | null;
  deviceName: string | null;
  applicationVersion: string | null;
  remoteEndPoint: string | null;
  lastActivityAt: Date | null;
  lastPausedAt: Date | null;
  nowPlaying: MediaServerNowPlaying | null;
  playState: MediaServerPlayState | null;
  transcoding: unknown;
  /** Données d'origine, conservées telles quelles dans les événements bruts (phase 5). */
  raw: unknown;
}

/** Entrée du journal d'activité Jellyfin (démarrage et arrêt de lecture, connexions…). */
export interface ActivityEntry {
  id: number;
  /** VideoPlayback, VideoPlaybackStopped, AudioPlayback… */
  type: string;
  date: Date;
  userId: string | null;
  itemId: string | null;
  /** Texte localisé de Jellyfin (« X a commencé la lecture de Y »). */
  name: string;
  raw: unknown;
}

export interface ActivityQuery {
  minDate: Date;
  startIndex: number;
  limit: number;
}

export interface ActivityPage {
  entries: ActivityEntry[];
  totalRecordCount: number;
}

/**
 * État de lecture que Jellyfin garde pour un utilisateur et un média (`UserItemDataDto`). Il ne
 * reflète que la DERNIÈRE lecture : chaque nouvelle lecture l'écrase. Pas d'expiration.
 */
export interface MediaServerUserItemData {
  /** Position de reprise ; 0 si la lecture s'est arrêtée trop tôt ou a été menée à son terme. */
  playbackPositionTicks: number;
  /** Média marqué comme vu. */
  played: boolean;
  lastPlayedDate: Date | null;
}

/** Types d'image relayés (affiche, fond, vignette, logo). */
export const MEDIA_IMAGE_TYPES = ['Primary', 'Backdrop', 'Thumb', 'Logo'] as const;
export type MediaImageType = (typeof MEDIA_IMAGE_TYPES)[number];

export interface MediaImageRequest {
  /** Image d'un média, ou photo de profil d'un utilisateur. */
  kind: 'item' | 'user';
  id: string;
  type: MediaImageType;
  /** Version de l'image (« tag » Jellyfin) : change quand l'image change. */
  tag?: string;
  /** Largeur maximale souhaitée (pixels). */
  maxWidth?: number;
}

export interface MediaImage {
  contentType: string;
  data: Buffer;
}

export interface MediaServerClient {
  getServerInfo(): Promise<MediaServerInfo>;
  getUsers(): Promise<MediaServerUser[]>;
  getLibraries(): Promise<MediaServerLibrary[]>;
  getItems(query: ItemsQuery): Promise<ItemsPage>;
  getSessions(): Promise<MediaServerSession[]>;
  getActivityLog(query: ActivityQuery): Promise<ActivityPage>;
  /** État de lecture d'un média pour un utilisateur ; `null` si Jellyfin ne le connaît pas. */
  getUserItemData(userId: string, itemId: string): Promise<MediaServerUserItemData | null>;
  /** Image d'un média ou d'un utilisateur ; `null` si elle n'existe pas. */
  getImage(request: MediaImageRequest): Promise<MediaImage | null>;
}
