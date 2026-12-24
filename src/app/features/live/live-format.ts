import type { LiveSessionDto, TranscodingDto } from '@contracts';
import { episodeLabel, formatPosition } from '../../shared/pipes/format';

/** Titre lisible : « Série - Titre » pour un épisode (saison et épisode en dessous), « Titre (année) » sinon. */
export function liveTitle(session: LiveSessionDto): string {
  const { item, series } = session;
  if (!series) return item.productionYear ? `${item.name} (${item.productionYear})` : item.name;
  return `${series.name ?? $localize`Série`} - ${item.name}`;
}

/** Ligne sous le titre : « Saison 1 · Épisode 2 » pour un épisode, « Film » pour un film. */
export function liveSubtitle(session: LiveSessionDto): string {
  const { item, series } = session;
  if (series) return episodeLabel(item.parentIndexNumber, item.indexNumber);
  return item.type === 'Movie' ? $localize`Film` : '';
}

/** Part regardée, de 0 à 100 ; `null` sans position ou sans durée connue. */
export function livePercent(session: LiveSessionDto): number | null {
  const { positionTicks, item } = session;
  if (positionTicks === null || !item.runtimeTicks) return null;
  return Math.min(100, Math.max(0, Math.round((positionTicks / item.runtimeTicks) * 100)));
}

/** « 26:25 / 48:25 », ou la position seule sans durée connue. */
export function livePosition(session: LiveSessionDto): string {
  const { positionTicks, item } = session;
  const total = item.runtimeTicks ? ` / ${formatPosition(item.runtimeTicks)}` : '';
  return `${formatPosition(positionTicks)}${total}`;
}

/** Appareil et application : « Salon · Jellyfin Android TV », avec la version si `withVersion`. */
export function liveDevice(session: LiveSessionDto, withVersion = false): string {
  const { device } = session;
  const client = [device.client, withVersion ? device.appVersion : null].filter(Boolean).join(' ');
  return [device.name, client].filter(Boolean).join(' · ');
}

/** Langues reconnues dans les libellés des pistes (codes ISO 639-1 courants). */
const LANGUAGE_CODES = [
  'fr', 'en', 'es', 'de', 'it', 'pt', 'nl', 'ja', 'ko', 'zh', 'ru', 'ar', 'pl', 'sv', 'da', 'nb', 'no', 'fi', 'cs', 'hu', 'ro',
  'el', 'tr', 'he', 'hi', 'th', 'vi', 'id', 'uk', 'bg', 'hr', 'sr', 'sk', 'sl', 'et', 'lv', 'lt', 'ca', 'eu', 'gl', 'fa', 'ms',
  'ta', 'te', 'bn', 'is', 'ga', 'cy', 'la',
];
const FRENCH_NAMES = new Intl.DisplayNames(['fr'], { type: 'language' });
const ENGLISH_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });
const lower = (text: string) => text.toLocaleLowerCase('fr-FR');

/**
 * Noms (en minuscules, français et anglais) de la langue par laquelle commence un libellé de piste :
 * « Français Forced » donne `['français', 'french']` ; vide si la langue n'est pas reconnue.
 */
function languageNames(firstPart: string): string[] {
  const word = lower(firstPart.split(' ')[0] ?? '');
  const code = LANGUAGE_CODES.find((candidate) => lower(FRENCH_NAMES.of(candidate) ?? '') === word || lower(ENGLISH_NAMES.of(candidate) ?? '') === word);
  return code ? [lower(FRENCH_NAMES.of(code) ?? ''), lower(ENGLISH_NAMES.of(code) ?? '')] : [];
}

/**
 * Libellé Jellyfin d'une piste découpé en pastilles : « Français - AC3 - 5.1 » donne
 * `['Français', 'AC3', '5.1']`. Le titre d'une piste répète souvent sa langue, en anglais
 * (« Français - French - … ») : cette répétition est retirée.
 */
export function streamParts(label: string | null): string[] {
  if (!label) return [];
  const parts = label
    .split(' - ')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const names = parts.length > 1 ? languageNames(parts[0]!) : [];
  return parts.filter((part, index) => index === 0 || !names.includes(lower(part)));
}

/** Vidéo convertie pendant le transcodage : « H264 1920×1080 » ; `null` si transmise telle quelle. */
export function convertedVideo(transcoding: TranscodingDto | null): string | null {
  if (transcoding?.isVideoDirect !== false) return null;
  const { videoCodec, width, height } = transcoding;
  return [videoCodec?.toUpperCase(), width && height ? `${width}×${height}` : null].filter(Boolean).join(' ') || null;
}

/** Audio converti pendant le transcodage : « AAC 2 canaux » ; `null` s'il est transmis tel quel. */
export function convertedAudio(transcoding: TranscodingDto | null): string | null {
  if (transcoding?.isAudioDirect !== false) return null;
  const { audioCodec, audioChannels } = transcoding;
  return [audioCodec?.toUpperCase(), audioChannels ? $localize`${audioChannels}:count: canaux` : null].filter(Boolean).join(' ') || null;
}
