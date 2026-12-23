import type { SessionEndReason } from '../../db/schema.js';
import type { RawPlaybackEventInput } from '../events/raw-event.js';

/**
 * Calcul du temps d'une session de lecture à partir de ses événements (fonctions pures).
 *
 * - Entre deux événements, le temps écoulé est compté comme « joué » si la lecture était en cours,
 *   comme « pause » sinon (horloge réelle : un saut dans la vidéo ou un chargement comptent comme
 *   temps passé devant la lecture, ce que mesure aussi Jellystat).
 * - Les positions (début, fin, maximum) sont suivies séparément : elles serviront au taux de complétion.
 * - Aucun seuil ici : une session de 3 secondes est calculée comme les autres.
 */

const TICKS_PER_MS = 10_000;

export interface OpenSession {
  id: number;
  jellyfinSessionId: string;
  itemId: string;
  startedAt: Date;
  state: 'active' | 'paused';
  lastEventAt: Date;
  playDurationMs: number;
  pauseDurationMs: number;
  startPositionTicks: number | null;
  endPositionTicks: number | null;
  maxPositionTicks: number | null;
  playMethod: string | null;
  hasGap: boolean;
}

export type AccountingEvent = Pick<RawPlaybackEventInput, 'type' | 'occurredAt' | 'positionTicks' | 'isPaused' | 'playMethod'>;

export interface AdvanceResult {
  session: OpenSession;
  /** Renseigné si l'événement termine la session. */
  endReason: SessionEndReason | null;
}

function withPosition(session: OpenSession, positionTicks: number | null | undefined): OpenSession {
  if (positionTicks === null || positionTicks === undefined) return session;
  return {
    ...session,
    startPositionTicks: session.startPositionTicks ?? positionTicks,
    endPositionTicks: positionTicks,
    maxPositionTicks: Math.max(session.maxPositionTicks ?? positionTicks, positionTicks),
  };
}

/**
 * Délai pendant lequel une lecture démarrée en pause à 0 peut encore « sauter » à son vrai départ.
 * Jellyfin for Android note parfois le démarrage d'une reprise à la position 0, en pause, puis
 * envoie le point de reprise une à deux secondes plus tard (constaté le 03/12/2026).
 */
export const DEFERRED_START_WINDOW_MS = 15_000;

/**
 * Saut minimal (15 s de média) : au-delà, la position ne peut pas venir de la lecture elle-même
 * dans la fenêtre ; en deçà (Android note souvent 0,02 s au lancement d'un vrai début), 0 reste.
 */
const DEFERRED_START_MIN_TICKS = DEFERRED_START_WINDOW_MS * TICKS_PER_MS;

/**
 * Vrai départ d'une reprise mal notée : la session a démarré en pause à la position 0, rien n'a
 * encore été joué, et l'événement arrive dans `DEFERRED_START_WINDOW_MS` avec une position d'au
 * moins `DEFERRED_START_MIN_TICKS`. Un saut fait par l'utilisateur après avoir lancé la lecture n'est pas concerné (du temps a
 * été joué). Le seuil de reprise (`resumeMinPercent`) reste appliqué par les statistiques.
 */
function withDeferredStart(session: OpenSession, event: AccountingEvent): OpenSession {
  const position = event.positionTicks;
  if (position === null || position === undefined || position < DEFERRED_START_MIN_TICKS) return session;
  const untouched = session.state === 'paused' && session.playDurationMs === 0 && session.startPositionTicks === 0 && session.maxPositionTicks === 0;
  if (!untouched || event.occurredAt.getTime() - session.startedAt.getTime() > DEFERRED_START_WINDOW_MS) return session;
  return { ...session, startPositionTicks: position };
}

/** Durée écoulée depuis le dernier événement (jamais négative : ordre d'arrivée garanti, horloges imparfaites). */
function elapsedMs(session: OpenSession, at: Date): number {
  return Math.max(0, at.getTime() - session.lastEventAt.getTime());
}

/** Applique un événement à une session ouverte (le démarrage est traité par `openSession`). */
export function advance(session: OpenSession, event: AccountingEvent): AdvanceResult {
  const elapsed = elapsedMs(session, event.occurredAt);
  let next: OpenSession = {
    ...withDeferredStart(session, event),
    playDurationMs: session.playDurationMs + (session.state === 'active' ? elapsed : 0),
    pauseDurationMs: session.pauseDurationMs + (session.state === 'paused' ? elapsed : 0),
    lastEventAt: event.occurredAt > session.lastEventAt ? event.occurredAt : session.lastEventAt,
    playMethod: event.playMethod ?? session.playMethod,
  };
  next = withPosition(next, event.positionTicks);

  switch (event.type) {
    case 'pause':
      return { session: { ...next, state: 'paused' }, endReason: null };
    case 'resume':
      return { session: { ...next, state: 'active' }, endReason: null };
    case 'stop':
      return { session: next, endReason: 'stopped' };
    case 'item_change':
      return { session: next, endReason: 'item_changed' };
    default:
      // progress, stream_change… : l'état de pause rapporté fait foi.
      return {
        session: { ...next, state: event.isPaused === true ? 'paused' : event.isPaused === false ? 'active' : next.state },
        endReason: null,
      };
  }
}

/** Nouvelle session à partir d'un démarrage (identifiant attribué par la base). */
export function openSession(
  id: number,
  jellyfinSessionId: string,
  itemId: string,
  event: AccountingEvent,
  hasGap = false,
): OpenSession {
  return withPosition(
    {
      id,
      jellyfinSessionId,
      itemId,
      startedAt: event.occurredAt,
      state: event.isPaused ? 'paused' : 'active',
      lastEventAt: event.occurredAt,
      playDurationMs: 0,
      pauseDurationMs: 0,
      startPositionTicks: null,
      endPositionTicks: null,
      maxPositionTicks: null,
      playMethod: event.playMethod ?? null,
      hasGap,
    },
    event.positionTicks,
  );
}

export interface GapOptions {
  /** Écart relatif toléré entre l'avancée de la position et le temps écoulé. */
  toleranceRatio: number;
  /** Écart absolu toujours toléré (latences, arrondis). */
  toleranceMs: number;
}

export const DEFAULT_GAP_OPTIONS: Readonly<GapOptions> = { toleranceRatio: 0.1, toleranceMs: 5_000 };

/**
 * Reprise d'une session restée ouverte pendant une période non observée (redémarrage du backend) :
 * - en pause avant et après : l'intervalle est compté en pause ;
 * - en lecture et la position a avancé d'autant que le temps écoulé (à la tolérance près) :
 *   l'intervalle est compté comme joué ;
 * - sinon : intervalle NON compté, session marquée `hasGap`.
 */
export function resumeAfterGap(session: OpenSession, event: AccountingEvent, options: GapOptions = DEFAULT_GAP_OPTIONS): OpenSession {
  const gap = elapsedMs(session, event.occurredAt);
  let next: OpenSession = { ...session, lastEventAt: event.occurredAt, playMethod: event.playMethod ?? session.playMethod };

  const stillPaused = session.state === 'paused' && event.isPaused === true;
  const positionDeltaMs =
    event.positionTicks != null && session.endPositionTicks != null
      ? (event.positionTicks - session.endPositionTicks) / TICKS_PER_MS
      : null;
  const consistentPlay =
    session.state === 'active' &&
    positionDeltaMs !== null &&
    Math.abs(positionDeltaMs - gap) <= Math.max(gap * options.toleranceRatio, options.toleranceMs);

  if (stillPaused) {
    next = { ...next, pauseDurationMs: next.pauseDurationMs + gap };
  } else if (consistentPlay) {
    next = { ...next, playDurationMs: next.playDurationMs + gap };
  } else {
    next = { ...next, hasGap: true };
  }
  next = withPosition(next, event.positionTicks);
  return { ...next, state: event.isPaused ? 'paused' : 'active' };
}
