import { DatePipe, JsonPipe, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, LOCALE_ID, computed, inject, input, linkedSignal } from '@angular/core';
import type { PlaybackEventDto, PlaybackEventType, PlaybackSessionDto } from '@contracts';
import { Paginator, type PaginatorState } from '@openng/optimus-ui/paginator';
import { Tag } from '@openng/optimus-ui/tag';
import { Timeline } from '@openng/optimus-ui/timeline';
import type { EventDay } from '../../../interfaces/event-day';
import type { EventLine } from '../../../interfaces/event-line';
import type { EventRow } from '../../../interfaces/event-row';
import { EVENT_TYPE_LABELS, SOURCE_LABELS, formatDay, formatDuration, formatPosition, playMethodLabel } from '../../../shared/pipes/format';
import { TicksPipe } from '../../../shared/pipes/format.pipes';
import { MethodTag } from '../../../shared/ui/method-tag/method-tag';
import { payloadLabel, progressCountLabel, rangeLabel, seekAmountLabel, seekLabel } from '../history-detail-page/playback-analysis';

/** Nombre d'étapes par page (tableau des événements bruts et frise). */
export const EVENTS_PER_PAGE = 25;

const NEUTRAL = 'bg-emphasis text-muted-color';
const BOUNDARY = 'bg-highlight';
const PAUSE = 'bg-amber-500/20 text-amber-800 dark:text-amber-300';
const SEEK = 'bg-sky-500/20 text-sky-800 dark:text-sky-300';

const EVENT_ICONS: Record<PlaybackEventType, { icon: string; tone: string }> = {
  start: { icon: 'ti ti-player-play', tone: BOUNDARY },
  stop: { icon: 'ti ti-player-stop', tone: BOUNDARY },
  pause: { icon: 'ti ti-player-pause', tone: PAUSE },
  resume: { icon: 'ti ti-player-play', tone: NEUTRAL },
  progress: { icon: 'ti ti-dots', tone: NEUTRAL },
  item_change: { icon: 'ti ti-player-skip-forward', tone: NEUTRAL },
  stream_change: { icon: 'ti ti-switch-horizontal', tone: NEUTRAL },
  gap: { icon: 'ti ti-plug-connected-x', tone: PAUSE },
  imported: { icon: 'ti ti-file-import', tone: NEUTRAL },
};

/** Valeur commune à tous les événements ; `undefined` si elle change de l'un à l'autre. */
function common<T>(values: readonly T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

/**
 * Événements bruts d'une lecture sur téléphone et tablette : une frise par jour (`p-timeline`), l'heure à gauche,
 * l'étape et sa position à droite. Toucher une étape la déplie : événements réunis (progressions, saut),
 * ou méthode, provenance et données d'origine. Méthode et provenance sont écrites une seule fois, en
 * tête, quand elles ne changent pas ; sinon sur chaque étape. Remplace le tableau de la page détaillée,
 * à partir des mêmes lignes (`buildEventRows`).
 */
@Component({
  selector: 'app-event-timeline',
  imports: [DatePipe, JsonPipe, NgTemplateOutlet, Paginator, Tag, Timeline, TicksPipe, MethodTag],
  templateUrl: './event-timeline.html',
  styleUrl: './event-timeline.css',
  // Marge de défilement : la barre du haut, fixe, ne cache pas le début de la frise.
  host: { class: 'block scroll-mt-32' },
})
export class EventTimeline {
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly rows = input.required<readonly EventRow[]>();
  protected readonly payloadLabel = payloadLabel;
  /** Lecture vue par chaque événement (étiquette de la méthode et son détail). */
  readonly sessions = input.required<ReadonlyMap<number, PlaybackSessionDto[]>>();
  /** Durée des vraies pauses, en millisecondes. */
  readonly pauses = input<ReadonlyMap<number, number | null>>(new Map());

  private readonly events = computed(() => this.rows().flatMap((row) => (row.kind === 'event' ? [row.event] : row.events)));
  protected readonly commonMethod = computed(() => common(this.events().map((event) => event.playMethod)));
  protected readonly commonSource = computed(() => common(this.events().map((event) => event.source)));
  protected readonly summary = computed(() => {
    const method = this.commonMethod();
    const source = this.commonSource();
    return [method ? $localize`Méthode : ${playMethodLabel(method)}:method:` : null, source ? this.sourceLabel(source) : null].filter(Boolean).join(' · ');
  });

  protected readonly perPage = EVENTS_PER_PAGE;
  protected readonly first = linkedSignal({ source: this.rows, computation: () => 0 });
  protected readonly opened = linkedSignal<readonly EventRow[], ReadonlySet<string>>({ source: this.rows, computation: () => new Set() });

  protected readonly days = computed<EventDay[]>(() => {
    const days: EventDay[] = [];
    for (const row of this.rows().slice(this.first(), this.first() + EVENTS_PER_PAGE)) {
      const line = this.toLine(row);
      const label = formatDay(line.event.occurredAt, this.locale);
      const day = days.at(-1);
      if (day?.label === label) day.lines.push(line);
      else days.push({ key: line.key, label, lines: [line] });
    }
    return days;
  });

  /** Frise alignée à gauche : colonne de l'heure à sa largeur (moitié de la place par défaut), rôles de liste. */
  protected readonly timelinePt = {
    root: { role: 'list' },
    event: { role: 'listitem', class: 'min-h-0' },
    eventOpposite: { class: 'flex-none px-0 pr-3' },
    eventContent: { class: 'min-w-0 pl-3 pr-0 pb-4' },
  };

  protected toggle(key: string): void {
    this.opened.update((opened) => {
      const next = new Set(opened);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  /** Page suivante : la frise se lit depuis son début. */
  protected changePage(state: PaginatorState): void {
    this.first.set(state.first ?? 0);
    this.host.nativeElement.scrollIntoView?.({ block: 'start' });
  }

  /** Les gabarits de p-timeline ne sont pas typés : retrouve le type d'une étape. */
  protected asLine(line: unknown): EventLine {
    return line as EventLine;
  }

  /** Événement réuni dont la méthode ou la provenance n'est pas celle affichée pour l'étape. */
  protected differs(child: PlaybackEventDto, line: EventLine): boolean {
    return child.playMethod !== line.event.playMethod || child.source !== line.event.source;
  }

  protected typeLabel(type: PlaybackEventDto['type']): string {
    return EVENT_TYPE_LABELS[type] ?? type;
  }

  protected sourceLabel(source: PlaybackEventDto['source']): string {
    return SOURCE_LABELS[source] ?? source;
  }

  private toLine(row: EventRow): EventLine {
    if (row.kind === 'event') {
      const { event } = row;
      const pause = this.pauses().get(event.id);
      return {
        key: row.key,
        label: this.typeLabel(event.type),
        ...(EVENT_ICONS[event.type] ?? EVENT_ICONS.progress),
        badge: pause ? { value: formatDuration(pause), severity: 'warn' } : null,
        position: event.positionTicks === null ? null : formatPosition(event.positionTicks),
        event,
        children: [],
        expandable: event.payload !== null,
      };
    }
    const event = row.events[0]!;
    const line = { key: row.key, event, children: row.events, expandable: true };
    if (row.kind === 'progress') {
      const last = row.events[row.events.length - 1]!;
      return {
        ...line,
        ...EVENT_ICONS.progress,
        label: progressCountLabel(row.events.length),
        badge: null,
        position: rangeLabel(formatPosition(event.positionTicks), formatPosition(last.positionTicks)),
      };
    }
    const forward = row.direction === 'forward';
    return {
      ...line,
      label: seekLabel(row.direction),
      icon: forward ? 'ti ti-player-track-next' : 'ti ti-player-track-prev',
      tone: SEEK,
      badge: { value: seekAmountLabel(row.direction, row.amountMs), severity: 'info' },
      position: rangeLabel(formatPosition(row.fromTicks), formatPosition(row.toTicks)),
    };
  }
}
