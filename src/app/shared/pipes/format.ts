import { formatDate } from '@angular/common';
import type { PlaybackEventSource, PlaybackEventType, PlaybackSessionDto, PlaybackSessionEndReason } from '@contracts';
import { activeLocale } from '../../core/i18n/active-language';
import type { WatchedShare } from '../../interfaces/watched-share';

/**
 * Mises en forme françaises des durées, positions et dates (fonctions pures, testées), utilisées par
 * les pipes `duration`, `ticks` et `relativeTime`.
 */

/** Ticks Jellyfin par milliseconde (1 tick = 100 ns). */
export const TICKS_PER_MS = 10_000;

/** Date et heure d'un moment précis (`formatDate`) : « 23/11/2026 à 21:05 ». */
export const DATE_TIME_FORMAT = $localize`dd/MM/yyyy 'à' HH:mm`;
/** Jour et heure, sans l'année : « 23/11 à 21:05 ». */
export const DAY_TIME_FORMAT = $localize`dd/MM 'à' HH:mm`;
/** Date longue et heure : « lundi 23 novembre 2026 à 21:05 ». */
export const LONG_DATE_TIME_FORMAT = $localize`EEEE d MMMM y 'à' HH:mm`;
/** Heure seule, à la française : « 21h05 ». */
export const SHORT_TIME_FORMAT = $localize`HH'h'mm`;
/** Date et heure, à la française : « 23/11/2026, 21h05 ». */
export const DATE_SHORT_TIME_FORMAT = $localize`dd/MM/yyyy, HH'h'mm`;

const pad = (value: number) => String(value).padStart(2, '0');

/** Titre d'un jour dans une liste : « Jeudi 17 décembre », avec l'année si ce n'est pas l'année en cours. */
/** Libellé et valeur : « Films : 2 » en français, « Films: 2 » en anglais. */
export function labelled(label: string, value: string): string {
  return $localize`${label}:label: : ${value}:value:`;
}

/** Nombre entier dans la langue active : « 12 345 » en français, « 12,345 » en anglais. */
export function formatCount(value: number): string {
  return value.toLocaleString(activeLocale());
}

/** Pourcentage : « 98 % » en français, « 98% » en anglais. */
export function formatPercent(value: number | string): string {
  return $localize`${value}:percent: %`;
}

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
  return hours === 0 ? $localize`${days}:days: j` : $localize`${days}:days: j ${hours}:hours: h`;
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

/** Date relative : « à l'instant », « il y a 5 minutes », « hier », « il y a 3 semaines ». */
export function formatRelativeTime(value: string | Date | null | undefined, now: Date = new Date()): string {
  if (value === null || value === undefined) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  if (Math.abs(seconds) < 45) return $localize`à l’instant`;
  const relativeFormat = new Intl.RelativeTimeFormat(activeLocale(), { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return relativeFormat.format(Math.round(seconds / 60), 'minute');
}

/** Méthodes de lecture Jellyfin (`PlayMethod`). */
const PLAY_METHOD_LABELS: Record<string, string> = { DirectPlay: $localize`Directe`, DirectStream: $localize`Flux direct`, Transcode: $localize`Transcodage` };

/** « Directe », « Flux direct », « Transcodage » ; « — » si inconnue. */
export function playMethodLabel(method: string | null | undefined): string {
  if (!method) return '—';
  return PLAY_METHOD_LABELS[method] ?? method;
}

/** Débit lisible : « 3,6 Mbit/s », « 640 kbit/s » ; « — » si inconnu. */
export function formatBitrate(bitsPerSecond: number | null | undefined): string {
  if (bitsPerSecond === null || bitsPerSecond === undefined || !Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return '—';
  if (bitsPerSecond >= 1_000_000) return `${(bitsPerSecond / 1_000_000).toLocaleString(activeLocale(), { maximumFractionDigits: 1 })} Mbit/s`;
  return `${Math.round(bitsPerSecond / 1000).toLocaleString(activeLocale())} kbit/s`;
}

/**
 * Raisons de transcodage de Jellyfin (`TranscodeReasons`). Les 13 raisons présentes dans l'export
 * Jellystat sont toutes traduites ; une raison inconnue est affichée telle quelle.
 */
const TRANSCODE_REASON_LABELS: Record<string, string> = {
  ContainerNotSupported: $localize`format de fichier non pris en charge`,
  VideoCodecNotSupported: $localize`codec vidéo non pris en charge`,
  AudioCodecNotSupported: $localize`codec audio non pris en charge`,
  SubtitleCodecNotSupported: $localize`format de sous-titres non pris en charge`,
  SecondaryAudioNotSupported: $localize`piste audio secondaire non prise en charge`,
  VideoResolutionNotSupported: $localize`résolution non prise en charge`,
  VideoCodecTagNotSupported: $localize`variante du codec vidéo non prise en charge`,
  AudioChannelsNotSupported: $localize`nombre de canaux audio non pris en charge`,
  VideoRangeTypeNotSupported: $localize`HDR non pris en charge`,
  AnamorphicVideoNotSupported: $localize`vidéo anamorphique non prise en charge`,
  DirectPlayError: $localize`échec de la lecture directe`,
  VideoLevelNotSupported: $localize`niveau du codec vidéo non pris en charge`,
  ContainerBitrateExceedsLimit: $localize`débit supérieur à la limite`,
};

export function transcodeReasonLabel(reason: string): string {
  return TRANSCODE_REASON_LABELS[reason] ?? reason;
}

const BYTE_UNITS = [$localize`octets`, $localize`Ko`, $localize`Mo`, $localize`Go`, $localize`To`, $localize`Po`];

/** Taille lisible en unités décimales (comme Jellyfin) : « 2,5 Go », « 4,7 To » ; « — » si inconnue. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < BYTE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toLocaleString(activeLocale(), { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${BYTE_UNITS[unit]}`;
}

/** Numéro d'épisode : « S1 · É2 » ; vide si inconnu. */
export function episodeCode(season: number | null | undefined, episode: number | null | undefined): string {
  if (season === null || season === undefined || episode === null || episode === undefined) return '';
  return $localize`S${season}:season: · É${episode}:episode:`;
}

/** Saison et épisode en clair : « Saison 1 · Épisode 2 » ; ce qui est inconnu est omis. */
export function episodeLabel(season: number | null | undefined, episode: number | null | undefined): string {
  return [season === null || season === undefined ? null : $localize`Saison ${season}:season:`, episode === null || episode === undefined ? null : $localize`Épisode ${episode}:episode:`]
    .filter(Boolean)
    .join(' · ');
}

/** Suffixes des rangs selon la catégorie ordinale de la langue (français : 1er, 2e ; anglais : 1st, 2nd, 3rd, 4th). */
const ORDINAL_SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: $localize`:@@ordinal.one:er`,
  two: $localize`:@@ordinal.two:e`,
  few: $localize`:@@ordinal.few:e`,
  other: $localize`:@@ordinal.other:e`,
};

/** Rang en toutes lettres abrégées : « 1er », « 2e », « 15e ». */
export function formatOrdinal(rank: number): string {
  const category = new Intl.PluralRules(activeLocale(), { type: 'ordinal' }).select(rank);
  return `${rank.toLocaleString(activeLocale())}${ORDINAL_SUFFIXES[category] ?? ORDINAL_SUFFIXES.other}`;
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
  return type === 'Episode' ? episodeLabel(season, episode) || $localize`Épisode` : $localize`Film`;
}

/** Provenance d'une session ou d'un événement. */
export const SOURCE_LABELS: Record<PlaybackEventSource, string> = {
  websocket: $localize`Suivi en direct`,
  polling: $localize`Suivi en direct (secours)`,
  activity_log: $localize`Journal d’activité (rattrapage)`,
  jellystat_import: $localize`Import Jellystat`,
  demo: $localize`Démonstration`,
};

/** Fin d'une session. */
export const END_REASON_LABELS: Record<PlaybackSessionEndReason, string> = {
  stopped: $localize`Arrêt de la lecture`,
  item_changed: $localize`Passage au média suivant`,
  session_lost: $localize`Contact perdu avec Jellyfin`,
  backend_restart: $localize`Lecture disparue au redémarrage du suivi`,
  imported: $localize`Importée`,
};

/** Type d'un événement brut. */
export const EVENT_TYPE_LABELS: Record<PlaybackEventType, string> = {
  start: $localize`Démarrage`,
  pause: $localize`Pause`,
  resume: $localize`Reprise`,
  progress: $localize`Progression`,
  stop: $localize`Arrêt`,
  item_change: $localize`Média suivant`,
  stream_change: $localize`Changement de flux`,
  gap: $localize`Interruption du suivi`,
  imported: $localize`Import`,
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
