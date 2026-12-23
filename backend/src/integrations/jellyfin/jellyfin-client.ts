import { z } from 'zod';
import type {
  ActivityPage,
  ActivityQuery,
  ItemsPage,
  ItemsQuery,
  MediaImage,
  MediaImageRequest,
  MediaItemKind,
  MediaProviderIds,
  MediaServerClient,
  MediaServerFile,
  MediaServerInfo,
  MediaServerItem,
  MediaServerLibrary,
  MediaServerSession,
  MediaServerUser,
  MediaServerUserItemData,
} from '../media-server.js';
import { SYNCED_ITEM_TYPES } from '../media-server.js';
import { normalizeJellyfinId } from './authorization.js';
import { JellyfinApiError, type JellyfinHttpClient } from './http-client.js';

/**
 * Client de l'API REST Jellyfin. Schémas établis d'après la spécification OpenAPI de Jellyfin 12.4
 * (SystemInfo, UserDto, BaseItemDto, SessionInfoDto) : champs facultatifs tolérés, champs
 * inconnus conservés (`loose`), pour rester compatible avec les versions voisines.
 */

const nullableString = z.string().nullish();
const nullableNumber = z.number().nullish();

const systemInfoSchema = z
  .object({ Id: nullableString, ServerName: nullableString, Version: nullableString, ProductName: nullableString })
  .loose();

const userSchema = z
  .object({
    Id: z.string(),
    Name: nullableString,
    PrimaryImageTag: nullableString,
    LastLoginDate: nullableString,
    LastActivityDate: nullableString,
    Policy: z
      .object({ IsAdministrator: z.boolean().nullish(), IsDisabled: z.boolean().nullish(), IsHidden: z.boolean().nullish() })
      .loose()
      .nullish(),
  })
  .loose();

const mediaSourceSchema = z
  .object({
    Path: nullableString,
    Size: nullableNumber,
    Bitrate: nullableNumber,
    Container: nullableString,
    MediaStreams: z.array(z.unknown()).nullish(),
  })
  .loose();

const baseItemSchema = z
  .object({
    Id: z.string(),
    Name: nullableString,
    Type: z.string(),
    CollectionType: nullableString,
    SortName: nullableString,
    ParentId: nullableString,
    SeriesId: nullableString,
    SeasonId: nullableString,
    SeriesName: nullableString,
    SeasonName: nullableString,
    IndexNumber: nullableNumber,
    ParentIndexNumber: nullableNumber,
    RunTimeTicks: nullableNumber,
    ProductionYear: nullableNumber,
    PremiereDate: nullableString,
    EndDate: nullableString,
    DateCreated: nullableString,
    CommunityRating: nullableNumber,
    OfficialRating: nullableString,
    Status: nullableString,
    Genres: z.array(z.string()).nullish(),
    ImageTags: z.record(z.string(), z.string()).nullish(),
    BackdropImageTags: z.array(z.string()).nullish(),
    ImageBlurHashes: z.record(z.string(), z.record(z.string(), z.string())).nullish(),
    ProviderIds: z.record(z.string(), z.string().nullable()).nullish(),
    Path: nullableString,
    Container: nullableString,
    MediaSources: z.array(mediaSourceSchema).nullish(),
  })
  .loose();

const itemsResultSchema = z
  .object({ Items: z.array(baseItemSchema), TotalRecordCount: z.number().int(), StartIndex: z.number().int().nullish() })
  .loose();

const sessionSchema = z
  .object({
    Id: nullableString,
    UserId: nullableString,
    UserName: nullableString,
    Client: nullableString,
    DeviceId: nullableString,
    DeviceName: nullableString,
    ApplicationVersion: nullableString,
    RemoteEndPoint: nullableString,
    LastActivityDate: nullableString,
    LastPausedDate: nullableString,
    NowPlayingItem: baseItemSchema.nullish(),
    PlayState: z
      .object({ PositionTicks: nullableNumber, IsPaused: z.boolean().nullish(), PlayMethod: nullableString })
      .loose()
      .nullish(),
    TranscodingInfo: z.unknown().nullish(),
  })
  .loose();

type BaseItem = z.infer<typeof baseItemSchema>;

const activityResultSchema = z
  .object({
    Items: z.array(
      z
        .object({
          Id: z.number().int(),
          Name: nullableString,
          Type: nullableString,
          ItemId: nullableString,
          Date: z.string(),
          UserId: nullableString,
        })
        .loose(),
    ),
    TotalRecordCount: z.number().int(),
  })
  .loose();

/** `UserItemDataDto` (spécification OpenAPI de Jellyfin 12.4) : seuls les champs utiles. */
const userItemDataSchema = z
  .object({
    PlaybackPositionTicks: z.number().int(),
    Played: z.boolean(),
    LastPlayedDate: nullableString,
  })
  .loose();

/** Champs supplémentaires demandés à Jellyfin (valeurs de l'énumération ItemFields). */
const ITEM_FIELDS = ['DateCreated', 'Genres', 'MediaSources', 'ParentId', 'Path', 'ProviderIds', 'SortName'] as const;

/** Identifiant « vide » de Jellyfin (session sans utilisateur, ex. connexion par clé API). */
const EMPTY_ID = '0'.repeat(32);

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1900 ? null : date;
}

function toId(value: string | null | undefined): string | null {
  if (!value) return null;
  const id = normalizeJellyfinId(value);
  return id === EMPTY_ID ? null : id;
}

function isSyncedType(type: string): type is MediaItemKind {
  return (SYNCED_ITEM_TYPES as readonly string[]).includes(type);
}

function mapFile(item: BaseItem): MediaServerFile | null {
  const source = item.MediaSources?.[0];
  if (!source && !item.Path) return null;
  return {
    path: source?.Path ?? item.Path ?? null,
    sizeBytes: source?.Size ?? null,
    bitrate: source?.Bitrate ?? null,
    container: source?.Container ?? item.Container ?? null,
    mediaStreams: source?.MediaStreams ?? [],
  };
}

/**
 * Identifiants IMDb, TMDB et TVDB lus dans `ProviderIds`. La spécification de Jellyfin ne fixe pas
 * l'écriture des clés (`Imdb`, `Tmdb`, `Tvdb` en pratique) : elles sont comparées sans tenir compte
 * des majuscules. Valeur vide, trop longue ou hors ASCII ignorée.
 */
export function mapProviderIds(providerIds: Record<string, string | null> | null | undefined): MediaProviderIds {
  const ids: MediaProviderIds = { imdb: null, tmdb: null, tvdb: null };
  for (const [key, value] of Object.entries(providerIds ?? {})) {
    const name = key.toLowerCase();
    const id = value?.trim() ?? '';
    if ((name === 'imdb' || name === 'tmdb' || name === 'tvdb') && id !== '' && id.length <= 32 && /^[\x21-\x7e]+$/.test(id)) ids[name] = id;
  }
  return ids;
}

export function mapItem(item: BaseItem): MediaServerItem | null {
  if (!isSyncedType(item.Type)) return null;
  const imageTags = item.ImageTags ?? {};
  const primaryTag = imageTags['Primary'];
  return {
    id: normalizeJellyfinId(item.Id),
    type: item.Type,
    name: item.Name ?? '',
    sortName: item.SortName ?? null,
    parentId: toId(item.ParentId),
    seriesId: toId(item.SeriesId),
    seasonId: toId(item.SeasonId),
    seriesName: item.SeriesName ?? null,
    seasonName: item.SeasonName ?? null,
    indexNumber: item.IndexNumber ?? null,
    parentIndexNumber: item.ParentIndexNumber ?? null,
    runtimeTicks: item.RunTimeTicks ?? null,
    productionYear: item.ProductionYear ?? null,
    premiereDate: toDate(item.PremiereDate),
    endDate: toDate(item.EndDate),
    dateCreated: toDate(item.DateCreated),
    communityRating: item.CommunityRating ?? null,
    officialRating: item.OfficialRating ?? null,
    status: item.Status ?? null,
    genres: item.Genres ?? [],
    imageTags,
    backdropImageTags: item.BackdropImageTags ?? [],
    primaryBlurhash: primaryTag ? (item.ImageBlurHashes?.['Primary']?.[primaryTag] ?? null) : null,
    providerIds: mapProviderIds(item.ProviderIds),
    file: mapFile(item),
  };
}

/** Taille maximale d'une image relayée (les images sont redimensionnées par Jellyfin). */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export class JellyfinClient implements MediaServerClient {
  constructor(private readonly http: JellyfinHttpClient) {}

  /**
   * Image d'un média (`/Items/{id}/Images/{type}`) ou photo de profil (`/UserImage?userId=`),
   * d'après la spécification OpenAPI de Jellyfin 12.4. `null` si Jellyfin répond 404.
   */
  async getImage(request: MediaImageRequest): Promise<MediaImage | null> {
    const [path, query] =
      request.kind === 'item'
        ? [`Items/${request.id}/Images/${request.type}`, { tag: request.tag, maxWidth: request.maxWidth, quality: 90 }]
        : ['UserImage', { userId: request.id, tag: request.tag }];
    try {
      return await this.http.getBinary(path, query, MAX_IMAGE_BYTES);
    } catch (error) {
      if (error instanceof JellyfinApiError && error.kind === 'not_found') return null;
      throw error;
    }
  }

  async getServerInfo(): Promise<MediaServerInfo> {
    const info = await this.http.get('System/Info', {}, systemInfoSchema);
    return {
      serverId: info.Id ? normalizeJellyfinId(info.Id) : '',
      serverName: info.ServerName ?? '',
      version: info.Version ?? '',
      productName: info.ProductName ?? null,
    };
  }

  async getUsers(): Promise<MediaServerUser[]> {
    const users = await this.http.get('Users', {}, z.array(userSchema));
    return users.map((user) => ({
      id: normalizeJellyfinId(user.Id),
      name: user.Name ?? '',
      primaryImageTag: user.PrimaryImageTag ?? null,
      isAdministrator: user.Policy?.IsAdministrator ?? false,
      isDisabled: user.Policy?.IsDisabled ?? false,
      isHidden: user.Policy?.IsHidden ?? false,
      lastLoginAt: toDate(user.LastLoginDate),
      lastActivityAt: toDate(user.LastActivityDate),
    }));
  }

  async getLibraries(): Promise<MediaServerLibrary[]> {
    const result = await this.http.get('Library/MediaFolders', {}, itemsResultSchema);
    return result.Items.map((folder) => ({
      id: normalizeJellyfinId(folder.Id),
      name: folder.Name ?? '',
      collectionType: folder.CollectionType ?? null,
      primaryImageTag: folder.ImageTags?.['Primary'] ?? null,
    }));
  }

  async getItems(query: ItemsQuery): Promise<ItemsPage> {
    const result = await this.http.get(
      'Items',
      {
        parentId: query.libraryId,
        recursive: true,
        includeItemTypes: query.types ?? SYNCED_ITEM_TYPES,
        fields: ITEM_FIELDS,
        excludeLocationTypes: ['Virtual'],
        isMissing: false,
        sortBy: ['DateCreated', 'SortName'],
        sortOrder: 'Ascending',
        startIndex: query.startIndex,
        limit: query.limit,
        enableTotalRecordCount: true,
        minDateLastSaved: query.minDateLastSaved,
      },
      itemsResultSchema,
    );
    return {
      items: result.Items.map(mapItem).filter((item): item is MediaServerItem => item !== null),
      totalRecordCount: result.TotalRecordCount,
      startIndex: result.StartIndex ?? query.startIndex,
    };
  }

  /**
   * Journal d'activité. Le filtre par type n'existe qu'à partir de Jellyfin 12 : le tri par type
   * est donc fait côté backend, pour rester compatible avec 10.10 et 10.11.
   */
  async getActivityLog(query: ActivityQuery): Promise<ActivityPage> {
    const result = await this.http.get(
      'System/ActivityLog/Entries',
      { minDate: query.minDate, hasUserId: true, startIndex: query.startIndex, limit: query.limit },
      activityResultSchema,
    );
    return {
      totalRecordCount: result.TotalRecordCount,
      entries: result.Items.flatMap((entry) => {
        const date = toDate(entry.Date);
        return date
          ? [{ id: entry.Id, type: entry.Type ?? '', date, userId: toId(entry.UserId), itemId: toId(entry.ItemId), name: entry.Name ?? '', raw: entry }]
          : [];
      }),
    };
  }

  /** `GET /UserItems/{itemId}/UserData?userId=` (Jellyfin 12.4) ; `null` si Jellyfin répond 404. */
  async getUserItemData(userId: string, itemId: string): Promise<MediaServerUserItemData | null> {
    try {
      const data = await this.http.get(`UserItems/${itemId}/UserData`, { userId }, userItemDataSchema);
      return { playbackPositionTicks: Math.max(0, data.PlaybackPositionTicks), played: data.Played, lastPlayedDate: toDate(data.LastPlayedDate) };
    } catch (error) {
      if (error instanceof JellyfinApiError && error.kind === 'not_found') return null;
      throw error;
    }
  }

  async getSessions(): Promise<MediaServerSession[]> {
    const sessions = await this.http.get('Sessions', {}, z.array(sessionSchema));
    return sessions.map(mapSession);
  }
}

/** Liste de sessions telle que reçue par REST (/Sessions) ou par WebSocket (message « Sessions »). */
export const sessionListSchema = z.array(sessionSchema);

/** Conversion d'une session Jellyfin (SessionInfoDto), partagée par le REST et le WebSocket. */
export function mapSession(session: z.infer<typeof sessionSchema>): MediaServerSession {
  const item = session.NowPlayingItem;
  return {
    id: session.Id ?? '',
    userId: toId(session.UserId),
    userName: session.UserName ?? null,
    client: session.Client ?? null,
    deviceId: session.DeviceId ?? null,
    deviceName: session.DeviceName ?? null,
    applicationVersion: session.ApplicationVersion ?? null,
    remoteEndPoint: session.RemoteEndPoint ?? null,
    lastActivityAt: toDate(session.LastActivityDate),
    lastPausedAt: toDate(session.LastPausedDate),
    nowPlaying: item
      ? {
          itemId: normalizeJellyfinId(item.Id),
          itemType: item.Type,
          name: item.Name ?? '',
          seriesId: toId(item.SeriesId),
          seasonId: toId(item.SeasonId),
          seriesName: item.SeriesName ?? null,
          seasonName: item.SeasonName ?? null,
          indexNumber: item.IndexNumber ?? null,
          parentIndexNumber: item.ParentIndexNumber ?? null,
          productionYear: item.ProductionYear ?? null,
          runtimeTicks: item.RunTimeTicks ?? null,
        }
      : null,
    playState: session.PlayState
      ? {
          positionTicks: session.PlayState.PositionTicks ?? null,
          isPaused: session.PlayState.IsPaused ?? false,
          playMethod: session.PlayState.PlayMethod ?? null,
        }
      : null,
    transcoding: session.TranscodingInfo ?? null,
    raw: session,
  };
}
