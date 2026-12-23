import { formatDate } from '@angular/common';
import type { PlaybackEventSource, PlaybackEventType, PlaybackSessionDto, PlaybackSessionEndReason } from '@contracts';
import type { WatchedShare } from '../../interfaces/watched-share';

/**
 * Mises en forme françaises des durées, positions et dates (fonctions pures, testées), utilisées par
 * les pipes `duration`, `ticks` et `relativeTime`.
 */

/** Ticks Jellyfin par milliseconde (1 tick = 100 ns). */
export const TICKS_PER_MS = 10_000;

const pad = (value: number) => String(value).padStart(2, '0');

/** Titre d'un jour dans une liste : « Jeudi 17 décembre », avec l'année si ce n'est pas l'année en cours. */
export function formatDay(date: string, locale: string): string {
  const thisYear = new Date(date).getFullYear() === new Date().getFullYear();
  const label = formatDate(date, thisYear ? 'EEEE d MMMM' : 'EEEE d MMMM y', locale);
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

/**
 * Durée lisible : « 45 s », « 12 min », « 1 h 05 », « 3 j 4 h ». Les valeurs négatives ou invalides
 * donnent « 0 s ».
 */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return ms === null || ms === undefined ? '—' : '0 s';
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) return `${totalHours} h ${pad(totalMinutes % 60)}`;
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours === 0 ? `${days} j` : `${days} j ${hours} h`;
}

/** Position dans un média : « 1:23:45 » ou « 23:45 ». */
export function formatPosition(ticks: number | null | undefined): string {
  if (ticks === null || ticks === undefined || !Number.isFinite(ticks) || ticks < 0) return '—';
  const totalSeconds = Math.floor(ticks / TICKS_PER_MS / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];
const relativeFormat = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

/** Date relative : « à l'instant », « il y a 5 minutes », « hier », « il y a 3 semaines ». */
export function formatRelativeTime(value: string | Date | null | undefined, now: Date = new Date()): string {
  if (value === null || value === undefined) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  if (Math.abs(seconds) < 45) return 'à l’instant';
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return relativeFormat.format(Math.round(seconds / 60), 'minute');
}

/** Méthodes de lecture Jellyfin (`PlayMethod`). */
const PLAY_METHOD_LABELS: Record<string, string> = { DirectPlay: 'Directe', DirectStream: 'Flux direct', Transcode: 'Transcodage' };

/** « Directe », « Flux direct », « Transcodage » ; « — » si inconnue. */
export function playMethodLabel(method: string | null | undefined): string {
  if (!method) return '—';
  return PLAY_METHOD_LABELS[method] ?? method;
}

/** Débit lisible : « 3,6 Mbit/s », « 640 kbit/s » ; « — » si inconnu. */
export function formatBitrate(bitsPerSecond: number | null | undefined): string {
  if (bitsPerSecond === null || bitsPerSecond === undefined || !Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return '—';
  if (bitsPerSecond >= 1_000_000) return `${(bitsPerSecond / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mbit/s`;
  return `${Math.round(bitsPerSecond / 1000).toLocaleString('fr-FR')} kbit/s`;
}

/**
 * Raisons de transcodage de Jellyfin (`TranscodeReasons`). Les 13 raisons présentes dans l'export
 * Jellystat sont toutes traduites ; une raison inconnue est affichée telle quelle.
 */
const TRANSCODE_REASON_LABELS: Record<string, string> = {
  ContainerNotSupported: 'format de fichier non pris en charge',
  VideoCodecNotSupported: 'codec vidéo non pris en charge',
  AudioCodecNotSupported: 'codec audio non pris en charge',
  SubtitleCodecNotSupported: 'format de sous-titres non pris en charge',
  SecondaryAudioNotSupported: 'piste audio secondaire non prise en charge',
  VideoResolutionNotSupported: 'résolution non prise en charge',
  VideoCodecTagNotSupported: 'variante du codec vidéo non prise en charge',
  AudioChannelsNotSupported: 'nombre de canaux audio non pris en charge',
  VideoRangeTypeNotSupported: 'HDR non pris en charge',
  AnamorphicVideoNotSupported: 'vidéo anamorphique non prise en charge',
  DirectPlayError: 'échec de la lecture directe',
  VideoLevelNotSupported: 'niveau du codec vidéo non pris en charge',
  ContainerBitrateExceedsLimit: 'débit supérieur à la limite',
};

export function transcodeReasonLabel(reason: string): string {
  return TRANSCODE_REASON_LABELS[reason] ?? reason;
}

const BYTE_UNITS = ['octets', 'Ko', 'Mo', 'Go', 'To', 'Po'];

/** Taille lisible en unités décimales (comme Jellyfin) : « 2,5 Go », « 4,7 To » ; « — » si inconnue. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < BYTE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${BYTE_UNITS[unit]}`;
}

/** Numéro d'épisode : « S1 · É2 » ; vide si inconnu. */
export function episodeCode(season: number | null | undefined, episode: number | null | undefined): string {
  if (season === null || season === undefined || episode === null || episode === undefined) return '';
  return `S${season} · É${episode}`;
}

/** Saison et épisode en clair : « Saison 1 · Épisode 2 » ; ce qui est inconnu est omis. */
export function episodeLabel(season: number | null | undefined, episode: number | null | undefined): string {
  return [season === null || season === undefined ? null : `Saison ${season}`, episode === null || episode === undefined ? null : `Épisode ${episode}`]
    .filter(Boolean)
    .join(' · ');
}

/** Rang en toutes lettres abrégées : « 1er », « 2e », « 15e ». */
export function formatOrdinal(rank: number): string {
  return rank === 1 ? '1er' : `${rank.toLocaleString('fr-FR')}e`;
}

/**
 * Titre lisible d'une session : « Série - Titre » pour un épisode (saison et épisode s'écrivent
 * en dessous, voir `episodeLabel`), le titre sinon.
 */
export function sessionTitle(session: Pick<PlaybackSessionDto, 'item' | 'series'>): string {
  return session.series ? `${session.series.name} - ${session.item.name}` : session.item.name;
}

/** Part regardée d'une lecture : position maximale atteinte sur la durée du média, en % (0 à 100) ; `null` si inconnue. */
export function sessionProgress(session: Pick<PlaybackSessionDto, 'maxPositionTicks' | 'runtimeTicks'>): number | null {
  if (!session.runtimeTicks || session.maxPositionTicks === null) return null;
  return Math.min(100, Math.round((session.maxPositionTicks / session.runtimeTicks) * 100));
}

/**
 * Part regardée d'une lecture, comme les statistiques la calculent : position maximale / durée si la
 * position est connue, sinon (import Jellystat, rattrapage sans position) temps joué / durée, estimée.
 * `null` si la durée du média est inconnue.
 */
export function sessionWatched(
  session: Pick<PlaybackSessionDto, 'maxPositionTicks' | 'runtimeTicks' | 'isEstimated' | 'playDurationMs'>,
): WatchedShare | null {
  if (!session.runtimeTicks) return null;
  // Position connue (suivi en direct, ou rattrapage dont Jellyfin a donné la position).
  if (session.maxPositionTicks !== null) return { percent: sessionProgress(session) ?? 0, estimated: false };
  return { percent: Math.min(100, Math.round(((session.playDurationMs * 10_000) / session.runtimeTicks) * 100)), estimated: true };
}

/** Ligne sous le titre d'un épisode : « Saison 1 · Épisode 2 » ; vide pour un film. */
export function sessionEpisodeLabel(session: Pick<PlaybackSessionDto, 'item' | 'series'>): string {
  return session.series ? episodeLabel(session.item.parentIndexNumber, session.item.indexNumber) : '';
}

/** Sous-titre du média d'une lecture : « Saison 2 · Épisode 3 » pour un épisode, « Film » sinon. */
export function sessionSubtitle(session: Pick<PlaybackSessionDto, 'item'>): string {
  const { parentIndexNumber: season, indexNumber: episode, type } = session.item;
  return type === 'Episode' ? episodeLabel(season, episode) || 'Épisode' : 'Film';
}

/** Provenance d'une session ou d'un événement. */
export const SOURCE_LABELS: Record<PlaybackEventSource, string> = {
  websocket: 'Suivi en direct',
  polling: 'Suivi en direct (secours)',
  activity_log: 'Journal d’activité (rattrapage)',
  jellystat_import: 'Import Jellystat',
  demo: 'Démonstration',
};

/** Fin d'une session. */
export const END_REASON_LABELS: Record<PlaybackSessionEndReason, string> = {
  stopped: 'Arrêt de la lecture',
  item_changed: 'Passage au média suivant',
  session_lost: 'Contact perdu avec Jellyfin',
  backend_restart: 'Lecture disparue au redémarrage du suivi',
  imported: 'Importée',
};

/** Type d'un événement brut. */
export const EVENT_TYPE_LABELS: Record<PlaybackEventType, string> = {
  start: 'Démarrage',
  pause: 'Pause',
  resume: 'Reprise',
  progress: 'Progression',
  stop: 'Arrêt',
  item_change: 'Média suivant',
  stream_change: 'Changement de flux',
  gap: 'Interruption du suivi',
  imported: 'Import',
};

const CODECS: Record<string, string> = { hevc: 'HEVC', h265: 'HEVC', h264: 'H.264', avc: 'H.264', av1: 'AV1', vp9: 'VP9', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2' };
const RANGES: Record<string, string> = {
  SDR: 'SDR',
  HDR: 'HDR',
  HDR10: 'HDR10',
  HDR10Plus: 'HDR10+',
  HLG: 'HLG',
  DOVI: 'Dolby Vision',
  DOVIWithHDR10: 'Dolby Vision · HDR10',
  DOVIWithHDR10Plus: 'Dolby Vision · HDR10+',
  DOVIWithHLG: 'Dolby Vision · HLG',
  DOVIWithSDR: 'Dolby Vision · SDR',
};

/** Résolution usuelle d'après la définition (la largeur d'abord : les films « 2.40:1 » ont une faible hauteur). */
export function resolutionLabel(width: number | null, height: number | null): string | null {
  if (!width || !height) return null;
  if (width >= 3200 || height >= 2000) return '4K';
  if (width >= 1800 || height >= 1000) return '1080p';
  if (width >= 1200 || height >= 700) return '720p';
  return `${height}p`;
}

/** Codec vidéo lisible (« hevc » → « HEVC »). */
export function codecLabel(codec: string | null): string | null {
  return codec ? (CODECS[codec.toLowerCase()] ?? codec.toUpperCase()) : null;
}

/** Plage dynamique lisible (« HDR10Plus » → « HDR10+ »). */
export function rangeLabel(range: string | null): string | null {
  return range ? (RANGES[range] ?? range) : null;
}
