import type { ItemDetailResponse, MediaFileDto, MediaStreamDto } from '@contracts';
import type { MediaQueryRepository } from '../../repositories/media-query.repository.js';
import type { StatsQueryRepository } from '../../repositories/stats-query.repository.js';
import { parseGenres, parseJson, toMediaRef } from '../stats/stats-query.service.js';

/**
 * Nom du fichier sans son dossier. Le chemin complet n'est jamais exposé : il contient le dossier
 * personnel du compte sur le serveur.
 */
export function fileNameOf(path: string | null): string | null {
  if (!path) return null;
  const name = path.split(/[\\/]/).pop()?.trim();
  return name ? name : null;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : null);
const flag = (value: unknown) => value === true;

/** Pistes d'un fichier, lues dans le `MediaStreams` de Jellyfin enregistré (JSON) ; entrées invalides ignorées. */
export function parseMediaStreams(json: string | null): MediaStreamDto[] {
  const value = parseJson(json);
  if (!Array.isArray(value)) return [];
  return value
    .filter((stream): stream is Record<string, unknown> => typeof stream === 'object' && stream !== null)
    .map((stream) => ({
      type: text(stream['Type']) ?? 'Other',
      title: text(stream['DisplayTitle']) ?? text(stream['Title']) ?? text(stream['Codec']) ?? 'Piste',
      language: text(stream['Language']),
      codec: text(stream['Codec']),
      isDefault: flag(stream['IsDefault']),
      isExternal: flag(stream['IsExternal']),
      videoRange: stream['Type'] === 'Video' ? videoRange(stream) : null,
      channels: stream['Type'] === 'Audio' && typeof stream['Channels'] === 'number' && stream['Channels'] > 0 ? stream['Channels'] : null,
    }));
}

/** Plage dynamique d'une piste vidéo (`SDR`, `HDR10`, `HDR10Plus`, `DOVIWithHDR10`…), `null` si inconnue. */
function videoRange(stream: Record<string, unknown>): string | null {
  const range = text(stream['VideoRangeType']) ?? text(stream['VideoRange']);
  return range === null || range === 'Unknown' ? null : range;
}

/** Définition de la première piste vidéo. */
function videoSize(json: string | null): { width: number | null; height: number | null } {
  const value = parseJson(json);
  if (!Array.isArray(value)) return { width: null, height: null };
  const video = value.find((stream): stream is Record<string, unknown> => typeof stream === 'object' && stream !== null && stream['Type'] === 'Video');
  const size = (entry: unknown) => (typeof entry === 'number' && entry > 0 ? entry : null);
  return { width: size(video?.['Width']), height: size(video?.['Height']) };
}

/** Étiquette du premier fond d'écran (`Backdrop` est une liste dans Jellyfin). */
export function firstBackdropTag(imageTags: string | null): string | null {
  const tags = parseJson(imageTags);
  if (typeof tags !== 'object' || tags === null || !('Backdrop' in tags)) return null;
  const backdrop = (tags as { Backdrop: unknown }).Backdrop;
  if (Array.isArray(backdrop)) return text(backdrop[0]);
  return text(backdrop);
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);

/** Fiche d'un média du catalogue (`GET /items/:id`). */
export class ItemDetailService {
  constructor(
    private readonly media: MediaQueryRepository,
    private readonly stats: StatsQueryRepository,
  ) {}

  async detail(id: string): Promise<ItemDetailResponse | null> {
    const [row, [info]] = await Promise.all([this.media.itemDetail(id), this.stats.findMedia([id])]);
    if (!row || !info) return null;
    const file: MediaFileDto | null = row.file
      ? {
          fileName: fileNameOf(row.file.path),
          sizeBytes: row.file.sizeBytes,
          bitrate: row.file.bitrate,
          container: row.file.container,
          ...videoSize(row.file.mediaStreams),
          streams: parseMediaStreams(row.file.mediaStreams),
        }
      : null;
    const content = row.type === 'Series' || row.type === 'Season' ? await this.media.containerContent(id, row.type) : null;
    return {
      media: toMediaRef(info, id),
      runtimeTicks: row.runtimeTicks,
      premiereDate: iso(row.premiereDate),
      endDate: iso(row.endDate),
      dateCreated: iso(row.dateCreated),
      communityRating: row.communityRating,
      officialRating: row.officialRating,
      status: row.status,
      genres: parseGenres(row.genres),
      backdropImageTag: firstBackdropTag(row.imageTags),
      library: row.library,
      series: row.series,
      file,
      content,
      replacedBy: row.replacedBy,
    };
  }
}
