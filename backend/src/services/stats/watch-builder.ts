import { localParts, type LocalParts } from './local-time.js';
import type { StatsSettings } from './stats-settings.js';

/**
 * Règles statistiques, en fonctions pures (aucun accès à la base) :
 * - regroupement des sessions d'un même utilisateur sur un même média en visionnages (reprises) ;
 * - complétion, « terminé », prise en compte (durée minimale) ;
 * - date et heure locales du visionnage, attribuées à son début ou à sa fin (réglage `watchDate`).
 * Voir TECHNICAL_DOCUMENTATION.md §10.
 */

/** Ticks Jellyfin par milliseconde (1 tick = 100 ns). */
const TICKS_PER_MS = 10_000;

/** Session terminée, telle que lue pour le calcul des statistiques. */
export interface StatsSession {
  id: number;
  userId: string;
  itemId: string;
  seriesId: string | null;
  libraryId: string | null;
  /** Type du média (`Movie`, `Episode`…). */
  mediaType: string;
  startedAt: Date;
  /** Fin de la session (`ended_at`, ou dernier événement reçu). */
  endedAt: Date;
  playDurationMs: number;
  /**
   * Position au début de la session : suivi en direct, ou position notée par Jellystat à la
   * détection de la lecture (import). `null` si inconnue (rattrapage par le journal d'activité).
   */
  startPositionTicks: number | null;
  maxPositionTicks: number | null;
  /** Durée du média : celle de la session, sinon celle du catalogue. */
  runtimeTicks: number | null;
  /** Session estimée (import Jellystat, rattrapage) : position non fiable. */
  isEstimated: boolean;
  /**
   * Session estimée d'un épisode, suivie aussitôt (`NEXT_EPISODE_WINDOW_MINUTES`) d'un autre épisode
   * de la même série par le même utilisateur : elle est allée jusqu'à la fin (ou au générique).
   */
  followedByOtherEpisode?: boolean;
}

/**
 * Délai entre la fin d'une session estimée et le début d'un autre épisode de la même série pour
 * conclure que la session est allée au bout. Jellystat date la fin au départ + temps joué, sans les
 * pauses : la fin réelle est souvent plus tardive, d'où cette marge.
 */
export const NEXT_EPISODE_WINDOW_MINUTES = 10;

/** Visionnage calculé, prêt à être écrit dans `stat_watches`. */
export interface ComputedWatch {
  userId: string;
  itemId: string;
  seriesId: string | null;
  libraryId: string | null;
  mediaType: string;
  firstStartedAt: Date;
  lastEndedAt: Date;
  /** Date de référence (réglage `watchDate`) : début de la première lecture ou fin de la dernière. */
  watchedAt: Date;
  sessionIds: number[];
  totalPlayMs: number;
  /** Part du média vue, de 0 à 1 ; `null` si la durée du média est inconnue. */
  maxCompletion: number | null;
  /** La complétion vient (au moins en partie) de la durée jouée et non de la position. */
  completionEstimated: boolean;
  isCounted: boolean;
  isCompleted: boolean;
  local: LocalParts;
}

interface Completion {
  /** Meilleure position atteinte, rapportée à la durée (sessions dont la position est fiable). */
  positional: number | null;
  /** Somme des durées jouées rapportées à la durée (sessions sans position fiable). */
  estimated: number | null;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/**
 * Complétion d'une session :
 * - position connue (suivi en direct, rattrapage dont Jellyfin a donné la position) : position
 *   maximale / durée du média ;
 * - sinon (import Jellystat, rattrapage sans position) : durée jouée / durée du média, marquée
 *   comme estimée.
 */
export function sessionCompletion(session: StatsSession): Completion {
  const runtime = session.runtimeTicks;
  if (runtime === null || runtime <= 0) return { positional: null, estimated: null };
  if (session.maxPositionTicks !== null) {
    return { positional: clamp01(session.maxPositionTicks / runtime), estimated: null };
  }
  return { positional: null, estimated: clamp01((session.playDurationMs * TICKS_PER_MS) / runtime) };
}

function mergeCompletion(a: Completion, b: Completion): Completion {
  const max = (x: number | null, y: number | null) => (x === null ? y : y === null ? x : Math.max(x, y));
  const sum = (x: number | null, y: number | null) => (x === null ? y : y === null ? x : clamp01(x + y));
  return { positional: max(a.positional, b.positional), estimated: sum(a.estimated, b.estimated) };
}

/** Complétion d'un visionnage : la plus forte des deux mesures ; estimée si c'est la durée jouée qui l'emporte. */
function resolveCompletion(completion: Completion): { value: number | null; estimated: boolean } {
  const { positional, estimated } = completion;
  if (positional === null && estimated === null) return { value: null, estimated: false };
  if (estimated !== null && (positional === null || estimated > positional)) return { value: round4(estimated), estimated: true };
  return { value: round4(positional ?? 0), estimated: false };
}

/**
 * Tolérance d'une reprise estimée : son départ doit tomber à ±10 min de l'arrêt estimé de la
 * lecture précédente (retours en arrière, pauses comptées dans le temps joué). Jellystat garde la
 * position de départ de la DERNIÈRE partie d'une ligne qu'il a fusionnée : sans cette vérification,
 * une telle ligne commencée au début passerait pour une reprise.
 */
const ESTIMATED_RESUME_TOLERANCE_TICKS = 10 * 60_000 * TICKS_PER_MS;
const DAY_MS = 86_400_000;

/**
 * Départ d'une session pour la reprise par position :
 * - la position notée, si elle est connue et d'au moins `resumeMinPercent` % ;
 * - sinon, pour une session estimée suivie aussitôt d'un autre épisode (`followedByOtherEpisode`)
 *   et plus courte que `REMAINING_RULE_MIN_COMPLETION` du média : durée du média − temps joué. Les
 *   applications Android notent souvent 0 au départ d'une reprise, avant de sauter au point de reprise ;
 * - sinon la position notée (inconnue ou sous le seuil : pas de reprise).
 */
export function resumeStartTicks(session: StatsSession, settings: StatsSettings): number | null {
  const start = session.startPositionTicks;
  const runtime = session.runtimeTicks;
  if (runtime === null || runtime <= 0) return start;
  if (start !== null && start >= (runtime * settings.resumeMinPercent) / 100) return start;
  const playedTicks = session.playDurationMs * TICKS_PER_MS;
  if (session.isEstimated && session.followedByOtherEpisode === true && playedTicks < runtime * REMAINING_RULE_MIN_COMPLETION) {
    return runtime - playedTicks;
  }
  return start;
}

/**
 * Reprise par position, au-delà de la fenêtre de reprise : la session démarre (`resumeStartTicks`)
 * à au moins `resumeMinPercent` % du média, moins de `resumeMaxDays` jours après la fin du visionnage.
 * - Suivi en direct : la position de départ suffit (retour en arrière compris).
 * - Lecture estimée (import Jellystat, rattrapage) : le départ doit en plus prolonger le visionnage
 *   précédent (tolérance ci-dessus) : là où la lecture précédente s'est arrêtée si on le sait, sinon
 *   son départ + sa durée jouée, sinon l'arrêt estimé du visionnage (`watchStopTicks`, part vue ×
 *   durée du média).
 * - Départ inconnu : jamais.
 */
export function isPositionResume(
  previous: StatsSession,
  session: StatsSession,
  gapMs: number,
  settings: StatsSettings,
  watchStopTicks: number | null = null,
): boolean {
  if (settings.resumeMaxDays <= 0 || gapMs >= settings.resumeMaxDays * DAY_MS) return false;
  const start = resumeStartTicks(session, settings);
  const runtime = session.runtimeTicks;
  if (start === null || runtime === null || runtime <= 0) return false;
  if (start < (runtime * settings.resumeMinPercent) / 100) return false;
  if (!session.isEstimated) return true;
  const expectedEnd =
    previous.maxPositionTicks ??
    (previous.startPositionTicks === null ? null : previous.startPositionTicks + previous.playDurationMs * TICKS_PER_MS) ??
    watchStopTicks;
  if (expectedEnd === null) return false;
  return Math.abs(start - expectedEnd) <= ESTIMATED_RESUME_TOLERANCE_TICKS;
}

/**
 * Part vue minimale pour que la règle du temps restant s'applique : sans elle, un média plus court
 * que ce temps serait « terminé » dès le début.
 */
export const REMAINING_RULE_MIN_COMPLETION = 0.75;

/**
 * Média « terminé » : complétion d'au moins `completionPercent` %, ou (générique) au plus
 * `completionRemainingMinutes` minutes restantes, à condition d'avoir vu `REMAINING_RULE_MIN_COMPLETION`.
 */
export function isCompleted(completion: number | null, runtimeTicks: number | null, settings: StatsSettings): boolean {
  if (completion === null) return false;
  if (completion >= settings.completionPercent / 100) return true;
  if (settings.completionRemainingMinutes <= 0 || runtimeTicks === null || runtimeTicks <= 0) return false;
  if (completion < REMAINING_RULE_MIN_COMPLETION) return false;
  const remainingTicks = (1 - completion) * runtimeTicks;
  return remainingTicks <= settings.completionRemainingMinutes * 60_000 * TICKS_PER_MS;
}

/** Durée du média : la dernière connue parmi les sessions (le catalogue a pu changer). */
const lastRuntime = (sessions: readonly StatsSession[]) =>
  sessions.reduce<number | null>((found, session) => (session.runtimeTicks !== null && session.runtimeTicks > 0 ? session.runtimeTicks : found), null);

interface WatchDraft {
  sessions: StatsSession[];
  completion: Completion;
  lastEndedAt: Date;
}

/** Arrêt estimé d'un visionnage en cours : part vue × durée du média (`null` si l'une est inconnue). */
function watchStopTicks(draft: WatchDraft): number | null {
  const completion = resolveCompletion(draft.completion).value;
  const runtime = lastRuntime(draft.sessions);
  return completion === null || runtime === null ? null : completion * runtime;
}

/**
 * Regroupe les sessions en visionnages. Deux sessions consécutives du même utilisateur sur le même
 * média forment un seul visionnage si le visionnage en cours n'est pas encore terminé **et** si
 * l'écart entre la fin de la première et le début de la suivante est inférieur à
 * `resumeWindowHours`, ou, au-delà, si la suivante est une reprise par position (`isPositionResume`).
 * L'ordre des sessions en entrée est indifférent. Chaque session appartient à un seul visionnage.
 */
export function buildWatches(sessions: readonly StatsSession[], settings: StatsSettings): ComputedWatch[] {
  const byPair = new Map<string, StatsSession[]>();
  for (const session of sessions) {
    const key = `${session.userId}|${session.itemId}`;
    const list = byPair.get(key);
    if (list) list.push(session);
    else byPair.set(key, [session]);
  }

  const windowMs = settings.resumeWindowHours * 3_600_000;
  const watches: ComputedWatch[] = [];
  for (const pairSessions of byPair.values()) {
    pairSessions.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.id - b.id);
    let current: WatchDraft | null = null;
    for (const session of pairSessions) {
      const completion = sessionCompletion(session);
      const gapMs = current ? session.startedAt.getTime() - current.lastEndedAt.getTime() : Infinity;
      const previous = current?.sessions.at(-1);
      // Fenêtre à 0 : pas de regroupement par délai, même pour deux sessions qui se chevauchent.
      const resumes =
        current !== null &&
        previous !== undefined &&
        ((windowMs > 0 && gapMs < windowMs) || isPositionResume(previous, session, gapMs, settings, watchStopTicks(current)));
      if (current && resumes && !isCompleted(resolveCompletion(current.completion).value, lastRuntime(current.sessions), settings)) {
        current.sessions.push(session);
        current.completion = mergeCompletion(current.completion, completion);
        if (session.endedAt > current.lastEndedAt) current.lastEndedAt = session.endedAt;
      } else {
        if (current) watches.push(finalize(current, settings));
        current = { sessions: [session], completion, lastEndedAt: session.endedAt };
      }
    }
    if (current) watches.push(finalize(current, settings));
  }
  return watches;
}

function finalize(draft: WatchDraft, settings: StatsSettings): ComputedWatch {
  const first = draft.sessions[0];
  if (!first) throw new Error('visionnage sans session');
  // Série et bibliothèque : la dernière valeur connue (le catalogue a pu être synchronisé entre-temps).
  const lastKnown = <K extends 'seriesId' | 'libraryId'>(key: K) =>
    draft.sessions.reduce<string | null>((found, session) => session[key] ?? found, null);
  const totalPlayMs = draft.sessions.reduce((total, session) => total + Math.max(0, session.playDurationMs), 0);
  const completion = resolveCompletion(draft.completion);
  const watchedAt = settings.watchDate === 'end' ? draft.lastEndedAt : first.startedAt;
  return {
    userId: first.userId,
    itemId: first.itemId,
    seriesId: lastKnown('seriesId'),
    libraryId: lastKnown('libraryId'),
    mediaType: draft.sessions.at(-1)?.mediaType ?? first.mediaType,
    firstStartedAt: first.startedAt,
    lastEndedAt: draft.lastEndedAt,
    watchedAt,
    sessionIds: draft.sessions.map((session) => session.id),
    totalPlayMs,
    maxCompletion: completion.value,
    completionEstimated: completion.estimated,
    isCounted: totalPlayMs >= settings.minPlaySeconds * 1000,
    isCompleted: isCompleted(completion.value, lastRuntime(draft.sessions), settings),
    local: localParts(watchedAt, settings.timezone),
  };
}
