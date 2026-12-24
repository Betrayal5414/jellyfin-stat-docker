import { NgTemplateOutlet, formatDate } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, LOCALE_ID, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ItemDetailResponse, MediaFileDto, PlaybackSessionDto, TranscodingDto } from '@contracts';
import { Dialog } from '@openng/optimus-ui/dialog';
import { TableModule } from '@openng/optimus-ui/table';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { Tag } from '@openng/optimus-ui/tag';
import { activeLocale } from '../../../core/i18n/active-language';
import { apiUrl } from '../../../core/api/api';
import { itemImageUrl } from '../../../core/api/stats-query';
import { phoneLayout } from '../../../core/responsive/media-query';
import type { TranscodingRow } from '../../../interfaces/transcoding-row';
import { mediaRoute } from '../../media-route';
import { DAY_TIME_FORMAT, codecLabel, formatBitrate, playMethodLabel, rangeLabel, resolutionLabel, sessionTitle, transcodeReasonLabel } from '../../pipes/format';
import { Poster } from '../poster/poster';
import { countLabel } from '../../../core/i18n/plural';

export type Severity = 'success' | 'info' | 'warn' | 'secondary';
const METHOD_SEVERITY: Record<string, Severity> = { DirectPlay: 'success', DirectStream: 'info', Transcode: 'warn' };

/** Couleur de la méthode : directe en vert, flux direct en bleu, transcodage en orange. */
export function methodSeverity(method: string | null): Severity {
  return METHOD_SEVERITY[method ?? ''] ?? 'secondary';
}

const AUDIO_CODECS: Record<string, string> = { eac3: 'EAC3', ac3: 'AC3', aac: 'AAC', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis' };

/** Codec audio lisible (« eac3 » → « EAC3 », « truehd » → « TrueHD »). */
export function audioCodecLabel(codec: string | null): string | null {
  return codec ? (AUDIO_CODECS[codec.toLowerCase()] ?? codec.toUpperCase()) : null;
}

/** Canaux audio : « mono », « stéréo », « 5.1 », « 7.1 », sinon « 4 canaux ». */
export function channelsLabel(channels: number | null): string | null {
  if (!channels) return null;
  return ({ 1: $localize`mono`, 2: $localize`stéréo`, 6: '5.1', 8: '7.1' } as Record<number, string>)[channels] ?? $localize`${channels}:count: canaux`;
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ') || null;
const upper = (text: string | null) => text?.toUpperCase() ?? null;
/** Raison avec une majuscule : « Codec audio non pris en charge ». */
const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase(activeLocale()) + text.slice(1);

/** Piste par défaut d'un type, sinon la première. */
function defaultStream(file: MediaFileDto | null, type: string) {
  const streams = file?.streams.filter((stream) => stream.type === type) ?? [];
  return streams.find((stream) => stream.isDefault) ?? streams[0] ?? null;
}

/**
 * Lignes du tableau « Fichier d'origine / Envoyé au lecteur » d'une lecture convertie. L'origine vient de
 * la fiche du fichier (piste audio par défaut : Jellyfin ne garde pas celle qui a été lue) ; ce qui a été
 * envoyé vient du détail du transcodage. Seules les valeurs converties sont signalées (en orange) ; une
 * piste transmise telle quelle (`isVideoDirect`, `isAudioDirect`) reste en texte normal. Les sous-titres
 * n'apparaissent que s'ils sont une raison du transcodage, l'accélération matérielle que si elle a servi.
 */
export function transcodingRows(transcoding: TranscodingDto, file: MediaFileDto | null): TranscodingRow[] {
  const video = defaultStream(file, 'Video');
  const audio = defaultStream(file, 'Audio');
  const sourceVideo = join(codecLabel(video?.codec ?? null), resolutionLabel(file?.width ?? null, file?.height ?? null), rangeLabel(video?.videoRange ?? null));
  const sentVideo = join(codecLabel(transcoding.videoCodec), resolutionLabel(transcoding.width, transcoding.height));
  const sourceAudio = join(audioCodecLabel(audio?.codec ?? null), channelsLabel(audio?.channels ?? null));
  const sentAudio = join(audioCodecLabel(transcoding.audioCodec), channelsLabel(transcoding.audioChannels));
  const status = (direct: boolean | null): TranscodingRow['status'] => (direct === false ? 'converted' : 'plain');

  const rows: TranscodingRow[] = [
    { label: $localize`Vidéo`, source: sourceVideo, sent: sentVideo ?? (transcoding.isVideoDirect ? sourceVideo : null), status: status(transcoding.isVideoDirect) },
    { label: $localize`Audio`, source: sourceAudio, sent: sentAudio ?? (transcoding.isAudioDirect ? sourceAudio : null), status: status(transcoding.isAudioDirect) },
  ];
  if (transcoding.reasons.includes('SubtitleCodecNotSupported')) {
    const codecs = [...new Set(file?.streams.filter((stream) => stream.type === 'Subtitle').map((stream) => upper(stream.codec)).filter((codec) => codec !== null))];
    const burnedIn = transcoding.isVideoDirect === false;
    rows.push({ label: $localize`Sous-titres`, source: codecs.join(', ') || null, sent: burnedIn ? $localize`Incrustés dans l'image` : null, status: burnedIn ? 'converted' : 'plain' });
  }
  const sourceContainer = upper(file?.container ?? null);
  const sentContainer = upper(transcoding.container);
  const containerChanged = sourceContainer !== null && sentContainer !== null && sourceContainer !== sentContainer;
  rows.push({ label: $localize`Conteneur`, source: sourceContainer, sent: sentContainer, status: containerChanged ? 'converted' : 'plain' });
  rows.push({ label: $localize`Débit`, source: file?.bitrate ? formatBitrate(file.bitrate) : null, sent: transcoding.bitrate ? formatBitrate(transcoding.bitrate) : null, status: 'plain' });
  const hardware = transcoding.hardwareAcceleration;
  if (hardware && hardware !== 'none') rows.push({ label: $localize`Accélération`, source: null, sent: hardware.toUpperCase(), status: 'plain' });
  return rows;
}

/** Lecture directe : le fichier tel quel, les deux colonnes identiques. */
export function directRows(file: MediaFileDto): TranscodingRow[] {
  const video = defaultStream(file, 'Video');
  const audio = defaultStream(file, 'Audio');
  const same = (label: string, value: string | null): TranscodingRow => ({ label, source: value, sent: value, status: 'plain' });
  return [
    same($localize`Vidéo`, join(codecLabel(video?.codec ?? null), resolutionLabel(file.width, file.height), rangeLabel(video?.videoRange ?? null))),
    same($localize`Audio`, join(audioCodecLabel(audio?.codec ?? null), channelsLabel(audio?.channels ?? null))),
    same($localize`Conteneur`, upper(file.container)),
    same($localize`Débit`, file.bitrate ? formatBitrate(file.bitrate) : null),
  ];
}

/** Ce que Jellyfin a fait, en une phrase, d'après ce qui a été copié ou converti. */
export function conversionSummary(transcoding: TranscodingDto): string {
  const { isVideoDirect: video, isAudioDirect: audio } = transcoding;
  if (video === false && audio === false) return $localize`Jellyfin a converti l'image et le son pour ce lecteur.`;
  if (video === false) return $localize`Jellyfin a converti l'image pour ce lecteur ; le son est transmis tel quel.`;
  if (audio === false) return $localize`Jellyfin a converti le son pour ce lecteur ; l'image est transmise telle quelle.`;
  if (video === true && audio === true) return $localize`Jellyfin a seulement changé le conteneur : l'image et le son sont transmis tels quels.`;
  return $localize`Jellyfin a converti le flux pour ce lecteur.`;
}

/** Couleurs de l'encadré, en classes Tailwind (texte foncé en clair, clair en sombre : contraste AA). */
const NOTICE_TONES = {
  success: 'border-green-500/40 bg-green-500/10 text-green-800 dark:text-green-300',
  warn: 'border-orange-500/40 bg-orange-500/10 text-orange-800 dark:text-orange-300',
  info: 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300',
  secondary: 'border-surface bg-emphasis',
} as const;

/** Pourquoi le détail manque : lecture importée, rattrapée, ou détail jamais reçu. */
export function missingDetail(session: PlaybackSessionDto): string {
  if (session.source === 'jellystat_import') return $localize`Lecture importée de Jellystat sans ce détail.`;
  if (session.source === 'activity_log') return $localize`Lecture rattrapée par le journal d'activité de Jellyfin, sans ce détail.`;
  return $localize`Jellyfin ne l'a pas envoyé pendant la lecture.`;
}

/** Priorité des méthodes : la plus lourde l'emporte (transcodage, puis flux direct, puis lecture directe). */
const METHOD_PRIORITY = ['Transcode', 'DirectStream', 'DirectPlay'];

/** Méthode qui résume des lectures : la plus lourde parmi les méthodes connues ; `null` si aucune. */
export function dominantMethod(sessions: readonly PlaybackSessionDto[]): string | null {
  return METHOD_PRIORITY.find((method) => sessions.some((session) => session.playMethod === method)) ?? null;
}

/** Appareil d'une lecture, pour regrouper par appareil : l'appareil connu, sinon l'application. */
const deviceKey = (session: PlaybackSessionDto) => session.device?.id ?? `client:${session.client ?? ''}`;

/**
 * Lectures à montrer pour des lectures d'un même visionnage (de la plus ancienne à la plus récente) :
 * celles de la méthode qui l'emporte, puis la dernière de chacune. En transcodage sur plusieurs
 * appareils, la dernière de chaque appareil (un onglet chacun) ; sinon la dernière seulement.
 */
export function shownSessions(sessions: readonly PlaybackSessionDto[]): PlaybackSessionDto[] {
  const method = dominantMethod(sessions);
  const candidates = sessions.filter((session) => session.playMethod === method);
  if (candidates.length === 0) return [];
  if (method !== 'Transcode') return [candidates.at(-1)!];
  const lastByDevice = new Map<string, PlaybackSessionDto>();
  for (const session of candidates) {
    lastByDevice.delete(deviceKey(session));
    lastByDevice.set(deviceKey(session), session);
  }
  // Onglets dans l'ordre de la dernière lecture de chaque appareil.
  return [...lastByDevice.values()];
}

/**
 * Détail de la méthode de lecture (variante B des maquettes) : un encadré (raison du transcodage, ou
 * lecture directe ; maison, sans l'animation d'apparition de `p-message`), puis un tableau qui compare le fichier d'origine et ce que le lecteur a reçu, les
 * valeurs converties en orange. Pour un visionnage de plusieurs lectures : la dernière lecture de la
 * méthode qui l'emporte, ou, en transcodage sur plusieurs appareils, un onglet par appareil avec sa
 * dernière lecture transcodée (`shownSessions`). Le fichier d'origine est lu dans la fiche du média
 * (`GET /items/:id`) à l'ouverture. Créée à l'ouverture et retirée à la fermeture par `app-method-tag`.
 */
@Component({
  selector: 'app-transcoding-dialog',
  imports: [NgTemplateOutlet, RouterLink, Dialog, TableModule, TabsModule, Tag, Poster],
  templateUrl: './transcoding-dialog.html',
  styleUrl: './transcoding-dialog.css',
})
export class TranscodingDialog {
  protected readonly text = {
    source: $localize`Origine`,
    sourceLong: $localize`Fichier d'origine`,
    sent: $localize`Envoyé`,
    sentLong: $localize`Envoyé au lecteur`,
    converted: $localize`Converti`,
  };
  /** Lectures du visionnage (une seule pour une lecture), de la plus ancienne à la plus récente. */
  readonly sessions = input.required<PlaybackSessionDto[]>();
  /** Boîte fermée (animation terminée) : le parent peut la retirer et rendre le focus. */
  readonly closed = output<void>();

  private readonly locale = inject(LOCALE_ID);
  protected readonly visible = signal(true);
  /** Valeurs converties : même taille que les pastilles du détail d'une lecture en direct. */
  protected readonly tagTokens = { root: { fontSize: '0.875rem', fontWeight: '600', padding: '0.125rem 0.625rem' } };

  /** Téléphone : tableau resserré (titres courts, valeurs converties en texte orange) pour tenir dans la boîte. */
  protected readonly phone = phoneLayout();
  protected readonly compactTokens = { headerCell: { sm: { padding: '0.5rem 0.25rem' } }, bodyCell: { sm: { padding: '0.5rem 0.25rem' } } };

  private readonly detail = httpResource<ItemDetailResponse>(() => apiUrl(`items/${this.sessions()[0]!.item.id}`));
  /** Fiche chargée (ou en échec) : le tableau peut s'afficher. */
  protected readonly fileReady = computed(() => !this.detail.isLoading());
  protected readonly file = computed(() => (this.detail.hasValue() ? this.detail.value().file : null));

  protected readonly first = computed(() => this.sessions()[0]!);
  private readonly method = computed(() => dominantMethod(this.sessions()));
  protected readonly title = computed(() => {
    const method = this.method();
    return method === 'DirectPlay' ? $localize`Lecture directe` : playMethodLabel(method);
  });
  protected readonly mediaTitle = computed(() => sessionTitle(this.first()));
  protected readonly imageUrl = computed(() => itemImageUrl(this.first().series?.id ?? this.first().item.id, null, 120));
  protected readonly titleRoute = computed(() => {
    const first = this.first();
    return mediaRoute({ id: first.item.id, type: first.item.type, seriesId: first.series?.id ?? null });
  });

  /** Une partie par lecture montrée : une seule, ou une par appareil (onglets). */
  protected readonly parts = computed(() => {
    const file = this.file();
    return shownSessions(this.sessions()).map((session) => {
      const transcoding = session.transcoding;
      const direct = session.playMethod === 'DirectPlay';
      const severity = methodSeverity(session.playMethod);
      const reasons = transcoding ? transcoding.reasons.map((reason) => capitalized(transcodeReasonLabel(reason))) : [];
      const notice = direct
        ? { tone: NOTICE_TONES.success, icon: 'ti ti-circle-check', titles: [$localize`Lecture directe`] }
        : transcoding
          ? {
              tone: severity === 'warn' ? NOTICE_TONES.warn : NOTICE_TONES.info,
              icon: severity === 'warn' ? 'ti ti-alert-triangle' : 'ti ti-info-circle',
              titles: reasons.length > 0 ? reasons : [$localize`Raison non précisée par Jellyfin`],
            }
          : { tone: NOTICE_TONES.secondary, icon: 'ti ti-info-circle', titles: [$localize`Jellyfin n'a pas donné la raison de cette conversion.`] };
      return {
        session,
        key: String(session.id),
        direct,
        notice,
        method: playMethodLabel(session.playMethod),
        severity,
        deviceName: session.device?.name ?? session.client ?? $localize`Appareil inconnu`,
        device: [session.device?.name, session.client ? `(${session.client})` : null].filter(Boolean).join(' '),
        when: formatDate(session.startedAt, DAY_TIME_FORMAT, this.locale),
        transcoding,
        summary: direct ? $localize`Le fichier est envoyé tel quel au lecteur : rien n'est converti.` : transcoding ? conversionSummary(transcoding) : missingDetail(session),
        rows: direct ? (file ? directRows(file) : []) : transcoding ? transcodingRows(transcoding, file) : [],
      };
    });
  });
  protected readonly tabbed = computed(() => this.parts().length > 1);

  /**
   * « Agnes · samedi 29 novembre 2026, 18:40 · Chrome (Jellyfin Web) » pour la lecture montrée ;
   * avec des onglets, « Agnes · samedi 29 novembre 2026 · 4 lectures » (heure et appareil dans l'onglet).
   */
  protected readonly meta = computed(() => {
    const first = this.first();
    if (this.tabbed()) {
      const plays = countLabel(this.sessions().length, { one: $localize`lecture`, other: $localize`lectures` });
      return `${first.user.name} · ${formatDate(first.startedAt, 'EEEE d MMMM y', this.locale)} · ${plays}`;
    }
    const part = this.parts()[0];
    const shown = part?.session ?? first;
    const when = formatDate(shown.startedAt, "EEEE d MMMM y, HH:mm", this.locale);
    return [`${first.user.name} · ${when}`, part?.device || null].filter(Boolean).join(' · ');
  });
}
