import type { PlaybackEventDto, PlaybackSessionDto } from '@contracts';
import type { EventRow } from '../../../interfaces/event-row';
import type { MediaRange, WatchedParts } from '../../../interfaces/watched-parts';
import { formatDuration } from '../../../shared/pipes/format';

/** Nom d'un saut dans le média. */
export const seekLabel = (direction: 'forward' | 'back') => (direction === 'forward' ? $localize`Avance rapide` : $localize`Retour en arrière`);
/** Durée d'un saut : « 2 min sautées », « 30 s revues ». */
export const seekAmountLabel = (direction: 'forward' | 'back', amountMs: number) =>
  direction === 'forward' ? $localize`${formatDuration(amountMs)}:duration: sautées` : $localize`${formatDuration(amountMs)}:duration: revues`;
/** Progressions consécutives réunies (toujours deux au moins). */
export const progressCountLabel = (count: number) => $localize`${count}:count: progressions`;
/** Intervalle entre deux positions ou deux heures : « 00:10:00 à 00:12:30 ». */
export const rangeLabel = (from: string, to: string) => $localize`${from}:from: à ${to}:to:`;
/** Nom de la zone des données d'origine d'un événement. */
export const payloadLabel = (event: string) => $localize`Données d’origine de l’événement ${event}:event:`;

/**
 * Lecture des événements bruts d'une lecture (page de détail, affichage seulement : les statistiques
 * n'en dépendent pas). Jellyfin ne signale pas les déplacements dans le média : ils se déduisent de
 * l'écart entre la position et le temps écoulé.
 * - **Saut** : entre deux événements suivis en direct, la position avance de plus de
 *   `JUMP_TOLERANCE_S` secondes de plus que le temps écoulé (avance rapide), ou recule de plus de
 *   `JUMP_TOLERANCE_S` (retour en arrière). Rien n'avance pendant une pause.
 * - **Micro-pause** : pause de moins de `MICRO_PAUSE_MS` collée à un saut ; l'application (Wholphin,
 *   Jellyfin for Android…) met la lecture en pause pendant le déplacement. Ce n'est pas une vraie pause.
 * Les événements du journal d'activité (sans position) sont ignorés.
 */

export const JUMP_TOLERANCE_S = 5;
export const MICRO_PAUSE_MS = 3_000;
/** Écart sous lequel deux parties vues sont réunies (arrondis des positions). */
const MERGE_GAP_S = 2;

const TICKS_PER_SECOND = 10_000_000;
const BOUNDARIES = new Set<PlaybackEventDto['type']>(['start', 'stop', 'item_change']);

interface Point {
  id: number | null;
  time: number;
  /** Position, en secondes. */
  position: number;
  paused: boolean;
}

const time = (event: PlaybackEventDto) => new Date(event.occurredAt).getTime();
const isLive = (event: PlaybackEventDto) => event.source !== 'activity_log';

/** Après cet événement, la lecture est-elle en pause ? */
function pausedAfter(event: PlaybackEventDto): boolean {
  if (event.type === 'pause') return true;
  if (event.type === 'resume' || event.type === 'start') return false;
  return event.isPaused === true;
}

/** Événements suivis en direct dont la position est connue, dans l'ordre chronologique. */
function points(events: readonly PlaybackEventDto[]): Point[] {
  return events
    .filter((event) => isLive(event) && event.positionTicks !== null)
    .map((event) => ({ id: event.id, time: time(event), position: (event.positionTicks ?? 0) / TICKS_PER_SECOND, paused: pausedAfter(event) }));
}

/** Écart, en secondes, entre le déplacement dans le média et le temps de lecture écoulé (0 si rien d'anormal). */
function gap(from: Point, to: Point): number {
  const expected = from.paused ? 0 : (to.time - from.time) / 1000;
  return to.position - from.position - expected;
}

/** Sauts de position : pour chaque événement qui en porte un, son ampleur en secondes (négative : retour en arrière). */
export function positionJumps(events: readonly PlaybackEventDto[]): Map<number, number> {
  const jumps = new Map<number, number>();
  const list = points(events);
  for (let i = 1; i < list.length; i++) {
    const delta = gap(list[i - 1]!, list[i]!);
    if (Math.abs(delta) > JUMP_TOLERANCE_S && list[i]!.id !== null) jumps.set(list[i]!.id!, delta);
  }
  return jumps;
}

/**
 * Événements qui accompagnent un saut : les événements porteurs d'un saut, les micro-pauses (pause de
 * moins de `MICRO_PAUSE_MS` collée à un saut) et la reprise qui clôt chacune.
 */
export function seekEvents(events: readonly PlaybackEventDto[], jumps = positionJumps(events)): { related: Set<number>; microPauses: Set<number> } {
  const related = new Set(jumps.keys());
  const microPauses = new Set<number>();
  const live = events.filter(isLive);
  live.forEach((event, index) => {
    if (event.type !== 'pause') return;
    const next = live[index + 1];
    const previous = live[index - 1];
    if (!next || time(next) - time(event) > MICRO_PAUSE_MS) return;
    const nearJump =
      jumps.has(event.id) || jumps.has(next.id) || (previous !== undefined && jumps.has(previous.id) && time(event) - time(previous) <= MICRO_PAUSE_MS);
    if (!nearJump) return;
    microPauses.add(event.id);
    related.add(event.id);
    if (next.type === 'resume') related.add(next.id);
  });
  return { related, microPauses };
}

/**
 * Lignes du tableau des événements : les sauts (avec leurs micro-pauses) réunis sur une ligne, les
 * progressions consécutives (deux ou plus) sur une autre, les autres événements chacun sur la sienne.
 */
export function buildEventRows(events: readonly PlaybackEventDto[]): EventRow[] {
  const jumps = positionJumps(events);
  const { related } = seekEvents(events, jumps);
  // Position juste avant chaque événement suivi en direct (départ d'un saut).
  const before = new Map<number, number>();
  const list = points(events);
  for (let i = 1; i < list.length; i++) if (list[i]!.id !== null) before.set(list[i]!.id!, list[i - 1]!.position);

  const rows: EventRow[] = [];
  let run: { kind: 'seek' | 'progress'; events: PlaybackEventDto[] } | null = null;
  const flush = () => {
    if (!run) return;
    const [first] = run.events;
    if (run.kind === 'progress' && run.events.length === 1) rows.push({ key: `e${first!.id}`, kind: 'event', event: first! });
    else if (run.kind === 'progress') rows.push({ key: `p${first!.id}`, kind: 'progress', events: run.events });
    else rows.push(seekRow(run.events, jumps, before));
    run = null;
  };
  for (const event of events) {
    // Démarrage, arrêt, changement de média gardent leur ligne, même s'ils portent un saut.
    const kind = related.has(event.id) && !BOUNDARIES.has(event.type) ? 'seek' : event.type === 'progress' ? 'progress' : null;
    if (run && run.kind === kind) {
      run.events.push(event);
      continue;
    }
    flush();
    if (kind) run = { kind, events: [event] };
    else rows.push({ key: `e${event.id}`, kind: 'event', event });
  }
  flush();
  return rows;
}

function seekRow(events: PlaybackEventDto[], jumps: Map<number, number>, before: Map<number, number>): EventRow {
  const jumping = events.filter((event) => jumps.has(event.id));
  const amounts = jumping.map((event) => jumps.get(event.id)!);
  const first = jumping[0];
  const last = jumping[jumping.length - 1];
  const from = first ? (before.get(first.id) ?? 0) : (events[0]!.positionTicks ?? 0) / TICKS_PER_SECOND;
  const to = last ? (last.positionTicks ?? 0) / TICKS_PER_SECOND : from;
  const direction = to >= from ? 'forward' : 'back';
  const amount = amounts.filter((value) => (direction === 'forward' ? value > 0 : value < 0)).reduce((sum, value) => sum + Math.abs(value), 0);
  return {
    key: `s${events[0]!.id}`,
    kind: 'seek',
    events,
    direction,
    fromTicks: Math.round(from * TICKS_PER_SECOND),
    toTicks: Math.round(to * TICKS_PER_SECOND),
    amountMs: Math.round(amount * 1000),
  };
}

/** Réunit des intervalles qui se touchent (à `tolerance` secondes près). */
function union(ranges: MediaRange[], tolerance = MERGE_GAP_S): MediaRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: MediaRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end + tolerance) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

/**
 * Parties du média lues pendant la lecture (secondes) : entre deux événements, la lecture avance du
 * temps écoulé (rien en pause) ; un saut coupe la partie lue. Le départ de la lecture sert de premier
 * point quand le premier événement suivi n'a pas de position. `null` sans aucune position.
 */
export function watchedParts(
  session: Pick<PlaybackSessionDto, 'startedAt' | 'startPositionTicks' | 'runtimeTicks'>,
  events: readonly PlaybackEventDto[],
): WatchedParts | null {
  const list = points(events);
  if (list.length === 0) return null;
  const started = new Date(session.startedAt).getTime();
  if (list[0]!.time > started) list.unshift({ id: null, time: started, position: (session.startPositionTicks ?? 0) / TICKS_PER_SECOND, paused: false });
  const end = session.runtimeTicks ? session.runtimeTicks / TICKS_PER_SECOND : Infinity;

  const played: MediaRange[] = [];
  for (let i = 1; i < list.length; i++) {
    const from = list[i - 1]!;
    const to = list[i]!;
    if (from.paused) continue;
    const elapsed = (to.time - from.time) / 1000;
    const reached = Math.abs(gap(from, to)) > JUMP_TOLERANCE_S ? from.position + elapsed : to.position;
    if (reached > from.position) played.push({ start: from.position, end: Math.min(reached, end) });
  }

  const seen = union(played);
  // Pendant un saut en plusieurs bonds, l'application lit quelques fractions de seconde entre deux
  // bonds : ces miettes ne coupent pas la partie sautée.
  const skipped = union(
    seen.slice(1).map((range, i) => ({ start: seen[i]!.end, end: range.start })),
    JUMP_TOLERANCE_S,
  );
  // Revu : ce qu'une partie lue recouvre d'une partie lue plus tôt dans le média.
  const again: MediaRange[] = [];
  const sorted = [...played].sort((a, b) => a.start - b.start);
  let reach = -Infinity;
  for (const range of sorted) {
    if (range.start < reach) again.push({ start: range.start, end: Math.min(range.end, reach) });
    reach = Math.max(reach, range.end);
  }
  return { seen, again: union(again).filter((range) => range.end - range.start >= MERGE_GAP_S), skipped };
}
