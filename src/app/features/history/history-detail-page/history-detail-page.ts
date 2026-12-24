import { DatePipe, JsonPipe, formatDate } from '@angular/common';
import { HttpContext, httpResource } from '@angular/common/http';
import { Component, LOCALE_ID, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { HistoryDetailResponse, PlaybackEventDto, PlaybackSessionDto, TranscodingDto } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Button, ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Message } from '@openng/optimus-ui/message';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { TableModule } from '@openng/optimus-ui/table';
import { Tag } from '@openng/optimus-ui/tag';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { SILENT_ERRORS, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { itemImageUrl } from '../../../core/api/stats-query';
import { stackedLayout } from '../../../core/responsive/media-query';
import { SessionActions, isInProgress } from '../../../core/history/session-actions';
import { DATE_TIME_FORMAT, LONG_DATE_TIME_FORMAT, SHORT_TIME_FORMAT, END_REASON_LABELS, EVENT_TYPE_LABELS, SOURCE_LABELS, formatDuration, formatPosition, sessionEpisodeLabel, sessionTitle, sessionWatched, transcodeReasonLabel } from '../../../shared/pipes/format';
import { DurationPipe, TicksPipe, PercentLabelPipe } from '../../../shared/pipes/format.pipes';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { mediaRoute } from '../../../shared/media-route';
import { MethodTag } from '../../../shared/ui/method-tag/method-tag';
import { Poster } from '../../../shared/ui/poster/poster';
import type { EventRow } from '../../../interfaces/event-row';
import type { PauseMark } from '../../../interfaces/pause-mark';
import type { WatchSegment } from '../../../interfaces/watch-segment';
import type { MediaRange } from '../../../interfaces/watched-parts';
import { SettingsApi } from '../../settings/settings-api';
import { EVENTS_PER_PAGE, EventTimeline } from '../event-timeline/event-timeline';
import { SessionTags } from '../session-tags/session-tags';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel, pluralForm } from '../../../core/i18n/plural';
import { buildEventRows, payloadLabel, seekAmountLabel, seekEvents, seekLabel, watchedParts } from './playback-analysis';

/** Statistiques, en court : « Comptée » ou « Non comptée », et la raison (lecture masquée, trop courte…). */
export function countedSummary(counted: PlaybackSessionDto['counted'], hiddenAt: string | null = null): { value: string; reason: string | null } {
  if (hiddenAt === null && counted === true) return { value: $localize`Comptée`, reason: null };
  return { value: $localize`Non comptée`, reason: notCountedReason(counted, hiddenAt) };
}

const pad2 = (value: number) => String(value).padStart(2, '0');

/** « hh:mm:ss » (heures comprises, sur deux chiffres) d'une durée en secondes. */
function clock(totalSeconds: number): string {
  return `${pad2(Math.floor(totalSeconds / 3600))}:${pad2(Math.floor(totalSeconds / 60) % 60)}:${pad2(totalSeconds % 60)}`;
}

/** Durée d'une pause : « 03 sec », « 02 min » (minutes entières), « 01h02 » (heures et minutes). */
export function pauseDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return $localize`${pad2(seconds)}:seconds: sec`;
  if (seconds < 3600) return $localize`${pad2(Math.floor(seconds / 60))}:minutes: min`;
  return $localize`${pad2(Math.floor(seconds / 3600))}:hours:h${pad2(Math.floor(seconds / 60) % 60)}:minutes:`;
}

/**
 * Vraies pauses (hors micro-pauses `exclude`) et leur durée en millisecondes jusqu'à l'événement
 * suivant (`null` pour une pause sans suite).
 */
export function realPauses(events: readonly PlaybackEventDto[], exclude: ReadonlySet<number> = new Set()): Map<number, number | null> {
  const pauses = new Map<number, number | null>();
  events.forEach((event, index) => {
    if (event.type !== 'pause' || exclude.has(event.id)) return;
    const next = events[index + 1];
    const duration = next ? new Date(next.occurredAt).getTime() - new Date(event.occurredAt).getTime() : null;
    pauses.set(event.id, duration !== null && duration >= 0 ? duration : null);
  });
  return pauses;
}

/**
 * Repères des vraies pauses sur la frise (les micro-pauses `exclude` d'une avance rapide n'en ont
 * pas) : position en % de la durée du média, et les lignes de son infobulle : l'heure (« 12h52 »), le
 * moment dans le média (« Pause à 00:06:30 »), la durée jusqu'à l'événement suivant (« Pendant 03 sec »),
 * absente pour une pause sans suite.
 */
export function pauseMarks(events: readonly PlaybackEventDto[], runtimeTicks: number | null, locale: string, exclude: ReadonlySet<number> = new Set()): PauseMark[] {
  if (!runtimeTicks) return [];
  const durations = realPauses(events, exclude);
  const marks: PauseMark[] = [];
  events.forEach((event) => {
    if (!durations.has(event.id) || event.positionTicks === null) return;
    const duration = durations.get(event.id) ?? null;
    marks.push({
      left: Math.min(100, (event.positionTicks / runtimeTicks) * 100),
      time: formatDate(event.occurredAt, SHORT_TIME_FORMAT, locale),
      position: $localize`Pause à ${clock(Math.floor(event.positionTicks / 10_000_000))}:position:`,
      duration: duration !== null ? $localize`Pendant ${pauseDuration(duration)}:duration:` : null,
    });
  });
  return marks;
}

/** Circonférence de l'anneau de la progression (rayon 26 dans une zone de 64 × 64). */
const RING_LENGTH = 2 * Math.PI * 26;

/** État statistique d'une session, en clair. */
export function countedLabel(counted: PlaybackSessionDto['counted'], hiddenAt: string | null = null): string {
  if (hiddenAt === null && counted === true) return $localize`Comptée dans les statistiques`;
  return $localize`Non comptée : ${notCountedReason(counted, hiddenAt)?.toLocaleLowerCase(activeLocale())}:reason:`;
}

/** Raison pour laquelle une session ne compte pas, avec sa majuscule ; `null` si elle compte. */
function notCountedReason(counted: PlaybackSessionDto['counted'], hiddenAt: string | null): string | null {
  if (hiddenAt !== null) return $localize`Lecture masquée`;
  if (counted === true) return null;
  if (counted === false) return $localize`Lecture trop courte`;
  return $localize`Lecture en cours, utilisateur exclu, bibliothèque non suivie ou calcul en attente`;
}

/**
 * Détail d'une session (`/historique/:id`) : informations de lecture et événements bruts reçus de
 * Jellyfin, avec leurs données d'origine. Une session inconnue affiche un message (sans notification).
 * La lecture peut être masquée (hors statistiques, aucune donnée supprimée) puis rendue visible, ou
 * supprimée définitivement (après confirmation) : retour à l'historique.
 */
const text = (value: unknown) => (typeof value === 'string' ? value : null);
const num = (value: unknown) => (typeof value === 'number' ? value : null);
const bool = (value: unknown) => (typeof value === 'boolean' ? value : null);

/**
 * Transcodage décrit par les données d'origine d'un événement (session Jellyfin ou ligne Jellystat :
 * `TranscodingInfo`) ; `null` si elles n'en ont pas (pas de transcodage à ce moment) ; `undefined` sans
 * données d'origine (progressions : elles ne gardent pas le JSON).
 */
export function payloadTranscoding(payload: unknown): TranscodingDto | null | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const info = (payload as Record<string, unknown>)['TranscodingInfo'];
  if (typeof info !== 'object' || info === null) return null;
  const t = info as Record<string, unknown>;
  const reasons = t['TranscodeReasons'];
  return {
    videoCodec: text(t['VideoCodec']),
    audioCodec: text(t['AudioCodec']),
    container: text(t['Container']),
    bitrate: num(t['Bitrate']),
    width: num(t['Width']),
    height: num(t['Height']),
    audioChannels: num(t['AudioChannels']),
    isVideoDirect: bool(t['IsVideoDirect']),
    isAudioDirect: bool(t['IsAudioDirect']),
    hardwareAcceleration: text(t['HardwareAccelerationType']),
    reasons: Array.isArray(reasons) ? reasons.filter((reason): reason is string => typeof reason === 'string') : [],
  };
}

/**
 * Lecture vue par chaque événement, pour l'étiquette cliquable de la colonne « Méthode » : la session,
 * avec la méthode de l'événement et le transcodage alors en cours (celui de ses données d'origine, ou du
 * dernier événement qui en avait ; à défaut, celui de la session si la méthode est la même).
 */
export function eventSessions(session: PlaybackSessionDto, events: readonly PlaybackEventDto[]): Map<number, PlaybackSessionDto[]> {
  const sessions = new Map<number, PlaybackSessionDto[]>();
  let current: TranscodingDto | null | undefined;
  for (const event of events) {
    const fromPayload = payloadTranscoding(event.payload);
    if (fromPayload !== undefined) current = fromPayload;
    const converted = event.playMethod === 'Transcode' || event.playMethod === 'DirectStream';
    const transcoding = !converted ? null : current !== undefined ? current : event.playMethod === session.playMethod ? session.transcoding : null;
    sessions.set(event.id, [{ ...session, playMethod: event.playMethod, transcoding }]);
  }
  return sessions;
}

/**
 * Événements affichés. Sur une lecture suivie en direct, les entrées du journal d'activité de
 * Jellyfin (démarrage, arrêt) doublent celles du direct sans rien apporter : elles sont masquées,
 * mais restent en base. Une lecture créée par le rattrapage n'a qu'elles : elles restent visibles.
 */
export function displayedEvents(session: PlaybackSessionDto | null, events: readonly PlaybackEventDto[]): readonly PlaybackEventDto[] {
  if (!session || session.source === 'activity_log') return events;
  return events.filter((event) => event.source !== 'activity_log');
}

@Component({
  selector: 'app-history-detail-page',
  imports: [PercentLabelPipe, 
    DatePipe, DurationPipe, JsonPipe, TicksPipe, RouterLink, Button, ButtonDirective, ButtonIcon, ButtonLabel, Card, Message, Skeleton, TableModule, Tag, Tooltip,
    EmptyState, EventTimeline, MethodTag, Poster, SessionTags,
  ],
  templateUrl: './history-detail-page.html',
  styleUrl: './history-detail-page.css',
})
export class HistoryDetailPage {
  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);
  private readonly actions = inject(SessionActions);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);
  /** Identifiant de la session (paramètre de l'adresse). */
  readonly id = input.required<string>();
  protected readonly hiding = signal(false);
  protected readonly hideError = signal<string | null>(null);
  protected readonly deleting = signal(false);
  protected readonly inProgress = isInProgress;

  protected readonly detail = httpResource<HistoryDetailResponse>(() => ({
    url: apiUrl(`history/${encodeURIComponent(this.id())}`),
    context: new HttpContext().set(SILENT_ERRORS, true),
  }));
  protected readonly session = computed(() => (this.detail.hasValue() ? this.detail.value().session : null));
  /** Raisons de la conversion, sous la méthode de lecture : « Codec audio non pris en charge ». */
  protected readonly conversionReasons = computed(() => {
    const reasons = this.session()?.transcoding?.reasons ?? [];
    const text = reasons.map(transcodeReasonLabel).join(', ');
    return text ? text.charAt(0).toLocaleUpperCase(activeLocale()) + text.slice(1) : null;
  });
  protected readonly events = computed(() => (this.detail.hasValue() ? displayedEvents(this.session(), this.detail.value().events) : []));
  /** Lecture vue par chaque événement (colonne « Méthode » cliquable), calculée une fois par chargement. */
  protected readonly eventMethodSessions = computed(() => {
    const session = this.session();
    return session ? eventSessions(session, this.events()) : new Map<number, PlaybackSessionDto[]>();
  });
  protected readonly error = computed(() => {
    const error = this.detail.error();
    if (!error) return null;
    return 'status' in error && (error.status === 404 || error.status === 400) ? $localize`Cette lecture n’existe pas ou plus.` : apiErrorMessage(error);
  });

  protected readonly heading = computed(() => {
    const session = this.session();
    return session ? sessionTitle(session) : '';
  });
  /** Lien du titre : la fiche du film ou de l'épisode, comme dans l'historique. */
  protected readonly titleRoute = computed(() => {
    const session = this.session();
    return session ? mediaRoute({ id: session.item.id, type: session.item.type, seriesId: session.series?.id ?? null }) : null;
  });
  /** « Saison 1 · Épisode 2 » sous le titre d'un épisode. */
  protected readonly episode = computed(() => {
    const session = this.session();
    return session ? sessionEpisodeLabel(session) : '';
  });
  protected readonly imageUrl = computed(() => {
    const session = this.session();
    return session ? itemImageUrl(session.series?.id ?? session.item.id, null, 240) : null;
  });
  /** Part du média regardée (position maximale, ou temps joué si la position est inconnue : estimée). */
  protected readonly watched = computed(() => {
    const session = this.session();
    return session ? sessionWatched(session) : null;
  });
  protected readonly ringDash = computed(() => `${((this.watched()?.percent ?? 0) / 100) * RING_LENGTH} ${RING_LENGTH}`);
  protected readonly counted = computed(() => {
    const session = this.session();
    return session ? countedSummary(session.counted, session.hiddenAt) : null;
  });
  /** Micro-pauses de l'application pendant un saut : ni trait sur la frise, ni durée de pause. */
  private readonly microPauses = computed(() => seekEvents(this.events()).microPauses);
  /** Parties du média vues, revues et sautées, d'après les événements suivis en direct. */
  private readonly parts = computed(() => {
    const session = this.session();
    return session ? watchedParts(session, this.events()) : null;
  });
  /**
   * Frise : parties vues, revues et sautées, en % de la durée du média. Sans position suivie en direct
   * (lecture importée…), une seule partie, du départ à la position maximale.
   */
  protected readonly frise = computed(() => {
    const session = this.session();
    const runtime = session?.runtimeTicks;
    if (!session || !runtime || session.maxPositionTicks === null) return null;
    const total = runtime / 10_000_000;
    const toSegment = (range: MediaRange): WatchSegment => ({
      left: Math.min(100, (range.start / total) * 100),
      width: Math.max(0, Math.min(100, (range.end / total) * 100) - Math.min(100, (range.start / total) * 100)),
    });
    const known = this.parts();
    const parts =
      known && known.seen.length > 0
        ? known
        : { seen: [{ start: (session.startPositionTicks ?? 0) / 10_000_000, end: session.maxPositionTicks / 10_000_000 }], again: [], skipped: [] };
    const length = (ranges: MediaRange[]) => ranges.reduce((sum, range) => sum + range.end - range.start, 0) * 1000;
    return {
      seen: parts.seen.map(toSegment),
      again: parts.again.map(toSegment),
      skipped: parts.skipped.map(toSegment),
      skippedMs: length(parts.skipped),
      againMs: length(parts.again),
    };
  });
  /** Infobulle à la largeur de son texte (comme la carte de chaleur). */
  protected readonly tooltipPt = { root: { style: { maxWidth: 'none' } } };
  /** Repères des vraies pauses sur la frise, avec leur infobulle (heure, position, durée). */
  protected readonly pauseMarks = computed(() => pauseMarks(this.events(), this.session()?.runtimeTicks ?? null, this.locale, this.microPauses()));
  /** Durée de chaque vraie pause, affichée dans le tableau des événements. */
  protected readonly pauseDurations = computed(() => realPauses(this.events(), this.microPauses()));
  protected readonly friseLabel = computed(() => {
    const session = this.session();
    const frise = this.frise();
    if (!session || !frise) return '';
    const parts = [
      $localize`Partie regardée : de ${formatPosition(session.startPositionTicks ?? 0)}:start: à ${formatPosition(session.maxPositionTicks)}:end: sur ${formatPosition(session.runtimeTicks)}:runtime:`,
    ];
    if (frise.skippedMs > 0) parts.push(seekAmountLabel('forward', frise.skippedMs));
    if (frise.againMs > 0) parts.push(seekAmountLabel('back', frise.againMs));
    const lower = (text: string) => text.toLocaleLowerCase(activeLocale());
    parts.push(...this.pauseMarks().map((mark) => [mark.time, lower(mark.position), mark.duration ? lower(mark.duration) : null].filter(Boolean).join(', ')));
    return parts.join(' ; ');
  });
  /** Événements à afficher : sauts et progressions consécutives réunis. */
  protected readonly eventRows = computed(() => buildEventRows(this.events()));
  protected readonly seekCounts = computed(() => {
    const rows = this.eventRows();
    const count = (direction: 'forward' | 'back') => rows.filter((row) => row.kind === 'seek' && row.direction === direction).length;
    return { forward: count('forward'), back: count('back') };
  });
  protected readonly formatDuration = formatDuration;
  protected readonly longDateTimeFormat = LONG_DATE_TIME_FORMAT;
  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  protected readonly seekLabel = seekLabel;
  protected readonly seekAmountLabel = seekAmountLabel;
  protected readonly payloadLabel = payloadLabel;
  protected readonly text = { hide: $localize`Masquer cette lecture`, show: $localize`Rendre visible` };
  protected readonly forwardCount = computed(() => countLabel(this.seekCounts().forward, { one: $localize`avance rapide`, other: $localize`avances rapides` }));
  protected readonly backCount = computed(() => countLabel(this.seekCounts().back, { one: $localize`retour en arrière`, other: $localize`retours en arrière` }));
  protected readonly pausesLabel = computed(() => pluralForm(this.pauseMarks().length, { one: $localize`Pause`, other: $localize`Pauses` }));
  protected readonly eventsHeader = computed(() => $localize`Événements bruts (${this.events().length}:count:)`);

  /** Nom de l'anneau : « 64 % du média regardé », « (estimation) » pour une part estimée. */
  protected ringLabel(share: { percent: number; estimated: boolean }): string {
    return share.estimated ? $localize`${share.percent}:percent: % du média regardé (estimation)` : $localize`${share.percent}:percent: % du média regardé`;
  }

  /** Bouton qui déplie les données d'origine d'un événement. */
  protected payloadToggleLabel(expanded: boolean, type: string): string {
    return expanded ? $localize`Masquer les données d’origine de l’événement ${type}:event:` : $localize`Afficher les données d’origine de l’événement ${type}:event:`;
  }

  /** Bouton qui déplie les événements d'un saut. */
  protected seekToggleLabel(expanded: boolean, count: number, direction: 'forward' | 'back'): string {
    if (direction === 'forward') {
      return expanded ? $localize`Masquer les ${count}:count: événements de l’avance rapide` : $localize`Afficher les ${count}:count: événements de l’avance rapide`;
    }
    return expanded ? $localize`Masquer les ${count}:count: événements du retour en arrière` : $localize`Afficher les ${count}:count: événements du retour en arrière`;
  }

  /** Bouton qui déplie des progressions réunies. */
  protected progressToggleLabel(expanded: boolean, count: number): string {
    return expanded ? $localize`Masquer les ${count}:count: progressions` : $localize`Afficher les ${count}:count: progressions`;
  }

  /** Téléphone et tablette : frise des événements (`app-event-timeline`) au lieu du tableau. */
  protected readonly stacked = stackedLayout();
  protected readonly eventsPerPage = EVENTS_PER_PAGE;
  protected readonly endReasonLabels = END_REASON_LABELS;
  protected readonly countedLabel = countedLabel;

  /** Masque la lecture ou la rend visible ; les statistiques de ce média pour cet utilisateur sont recalculées. */
  protected async toggleHidden(session: PlaybackSessionDto): Promise<void> {
    const hide = session.hiddenAt === null;
    this.hideError.set(null);
    this.hiding.set(true);
    try {
      const response = await this.api.setSessionHidden(session.id, hide);
      this.detail.update((detail) => (detail ? { ...detail, session: response.session } : detail));
      this.messages.add({
        severity: 'success',
        summary: hide ? $localize`Lecture masquée` : $localize`Lecture rendue visible`,
        detail: hide ? $localize`Elle ne compte plus dans les statistiques et n’apparaît plus dans l’historique.` : $localize`Elle compte de nouveau dans les statistiques.`,
        life: 4000,
      });
    } catch (error) {
      this.hideError.set(apiErrorMessage(error));
    } finally {
      this.hiding.set(false);
    }
  }

  /** Supprime définitivement la lecture (après confirmation), puis revient à l'historique. */
  protected async remove(session: PlaybackSessionDto): Promise<void> {
    this.deleting.set(true);
    try {
      if (await this.actions.remove([session], $localize`de « ${sessionTitle(session)}:title: » (${session.user.name}:user:)`)) await this.router.navigate(['/historique']);
    } finally {
      this.deleting.set(false);
    }
  }

  /** Les lignes de p-table ne sont pas typées : retrouve le type d'une ligne d'événements. */
  protected asRow(row: unknown): EventRow {
    return row as EventRow;
  }

  // Libellés par méthode, valeur brute si inconnue.
  protected typeLabel(type: PlaybackEventDto['type']): string {
    return EVENT_TYPE_LABELS[type] ?? type;
  }

  protected sourceLabel(source: PlaybackEventDto['source']): string {
    return SOURCE_LABELS[source] ?? source;
  }
}
