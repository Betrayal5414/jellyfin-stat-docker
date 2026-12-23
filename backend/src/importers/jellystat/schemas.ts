import { z } from 'zod';

/**
 * Schémas des lignes d'un export JSONL Jellystat (format de sauvegarde de Jellystat 1.1.12),
 * établis d'après l'analyse de l'export réel (doc/AUDIT_PHASE1.md §5) :
 * - grands entiers (ticks, tailles, durées) sérialisés en TEXTE ;
 * - dates ISO 8601 en UTC ;
 * - identifiants Jellyfin de 32 caractères hexadécimaux (l'Id d'un épisode est EpisodeId + SeasonId).
 * Les champs inconnus sont conservés (`loose`) : ils restent dans la copie JSON d'origine.
 */

const jellyfinId = z
  .string()
  .transform((value) => value.replaceAll('-', '').toLowerCase())
  .pipe(z.string().regex(/^[0-9a-f]{32}$/, 'identifiant Jellyfin attendu'));

const optionalId = z.preprocess((value) => (value === '' ? null : value), jellyfinId.nullish());

/** Entier sérialisé en texte ou en nombre (BIGINT de PostgreSQL). */
const integer = z
  .union([z.number(), z.string().regex(/^-?\d+$/)])
  .transform((value) => Number(value))
  .pipe(z.number().int().refine(Number.isSafeInteger, 'entier trop grand'));

/** Date ISO ; la date « vide » de .NET (année < 1900) est traitée comme absente. */
const date = z
  .string()
  .transform((value) => new Date(value))
  .pipe(z.date({ error: 'date invalide' }));
const optionalDate = date.nullish().transform((value) => (value && value.getUTCFullYear() >= 1900 ? value : null));

export const librarySchema = z
  .object({
    Id: jellyfinId,
    Name: z.string(),
    CollectionType: z.string().nullish(),
    ImageTagsPrimary: z.string().nullish(),
    archived: z.boolean().nullish(),
  })
  .loose();

export const itemSchema = z
  .object({
    Id: jellyfinId,
    Name: z.string(),
    Type: z.string(),
    ParentId: optionalId,
    PremiereDate: optionalDate,
    EndDate: optionalDate,
    DateCreated: optionalDate,
    CommunityRating: z.number().nullish(),
    RunTimeTicks: integer.nullish(),
    ProductionYear: z.number().int().nullish(),
    Status: z.string().nullish(),
    ImageTagsPrimary: z.string().nullish(),
    ImageTagsLogo: z.string().nullish(),
    ImageTagsThumb: z.string().nullish(),
    BackdropImageTags: z.string().nullish(),
    PrimaryImageHash: z.string().nullish(),
    Genres: z.array(z.string()).nullish(),
    archived: z.boolean().nullish(),
  })
  .loose();

export const seasonSchema = z
  .object({
    Id: jellyfinId,
    Name: z.string(),
    IndexNumber: z.number().int().nullish(),
    SeriesId: jellyfinId,
    SeriesName: z.string().nullish(),
    archived: z.boolean().nullish(),
  })
  .loose();

export const episodeSchema = z
  .object({
    EpisodeId: jellyfinId,
    Name: z.string(),
    SeriesId: jellyfinId,
    SeasonId: jellyfinId,
    SeriesName: z.string().nullish(),
    SeasonName: z.string().nullish(),
    IndexNumber: z.number().int().nullish(),
    ParentIndexNumber: z.number().int().nullish(),
    PremiereDate: optionalDate,
    DateCreated: optionalDate,
    OfficialRating: z.string().nullish(),
    CommunityRating: z.number().nullish(),
    RunTimeTicks: integer.nullish(),
    ProductionYear: z.number().int().nullish(),
    PrimaryImageHash: z.string().nullish(),
    archived: z.boolean().nullish(),
  })
  .loose();

export const userSchema = z
  .object({
    Id: jellyfinId,
    Name: z.string(),
    PrimaryImageTag: z.string().nullish(),
    LastLoginDate: optionalDate,
    LastActivityDate: optionalDate,
    IsAdministrator: z.boolean().nullish(),
  })
  .loose();

export const playbackSchema = z
  .object({
    Id: z.string().min(1).max(64),
    UserId: jellyfinId,
    UserName: z.string().nullish(),
    Client: z.string().nullish(),
    DeviceName: z.string().nullish(),
    DeviceId: z.string().nullish(),
    ApplicationVersion: z.string().nullish(),
    NowPlayingItemId: jellyfinId,
    NowPlayingItemName: z.string().nullish(),
    SeasonId: optionalId,
    SeriesName: z.string().nullish(),
    EpisodeId: optionalId,
    PlaybackDuration: integer.pipe(z.number().min(0, 'durée négative')),
    ActivityDateInserted: date,
    PlayMethod: z.string().nullish(),
    IsPaused: z.boolean().nullish(),
    TranscodingInfo: z.unknown().nullish(),
    PlayState: z.object({ PositionTicks: integer.nullish() }).loose().nullish(),
    RemoteEndPoint: z.string().nullish(),
  })
  .loose();

export const itemInfoSchema = z
  .object({
    Id: jellyfinId,
    Path: z.string().nullish(),
    Size: integer.nullish(),
    Bitrate: integer.nullish(),
    MediaStreams: z.array(z.unknown()).nullish(),
    Type: z.string().nullish(),
  })
  .loose();

/** Tables connues de l'export, dans l'ordre où Jellystat les écrit. */
export const JELLYSTAT_TABLES = [
  'jf_libraries',
  'jf_library_items',
  'jf_library_seasons',
  'jf_library_episodes',
  'jf_users',
  'jf_playback_activity',
  'jf_playback_reporting_plugin_data',
  'jf_item_info',
] as const;
export type JellystatTable = (typeof JELLYSTAT_TABLES)[number];
