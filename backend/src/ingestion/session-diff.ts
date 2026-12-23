import type { MediaSource } from '../db/schema.js';
import type { MediaServerSession } from '../integrations/media-server.js';
import type { RawPlaybackEventInput } from '../services/events/raw-event.js';

/**
 * Moteur de différences : Jellyfin ne pousse aucun événement « lecture démarrée / arrêtée » ; il
 * envoie l'état complet des sessions. On compare deux états successifs pour en déduire les
 * événements de lecture. Fonction pure (aucune entrée/sortie) : entièrement testable.
 *
 * Données d'origine (JSON) : conservées intégralement pour chaque changement d'état (démarrage,
 * pause, reprise, changement de qualité ou de média, arrêt), mais pas pour les progressions, dont
 * les informations utiles (position, pause, méthode) sont déjà dans leurs colonnes. Volume de la
 * base divisé par 15 environ (mesuré sur de vraies lectures).
 *
 * | Événement      | Condition                                                       |
 * |----------------|-----------------------------------------------------------------|
 * | start          | nouvelle session Jellyfin avec un média en cours                |
 * | item_change    | même session, autre média : l'ancien s'arrête, le nouveau démarre |
 * | pause / resume | changement de l'état de pause                                   |
 * | stream_change  | changement de méthode de lecture ou de transcodage (qualité)    |
 * | progress       | position modifiée, au plus une fois par intervalle (sans JSON)  |
 * | stop           | la session ou son média a disparu                               |
 */

/** Sessions créées par le backend lui-même auprès de Jellyfin : jamais suivies. */
export const OWN_DEVICE_IDS: ReadonlySet<string> = new Set(['jellyfin-stat-backend', 'jellyfin-stat-auth']);

export interface TrackedPlayback {
  jellyfinSessionId: string;
  itemId: string;
  userId: string | null;
  deviceId: string | null;
  isPaused: boolean;
  playMethod: string | null;
  streamSignature: string;
  positionTicks: number | null;
  /** Dernier événement émis pour cette lecture (sert à espacer les « progress »). */
  lastEventAtMs: number;
  raw: unknown;
  /** Dernier état connu de la session (utilisateur, appareil, média…). */
  session: MediaServerSession;
}

export type TrackerState = ReadonlyMap<string, TrackedPlayback>;

export interface DiffOptions {
  source: MediaSource;
  /** Intervalle minimal entre deux événements « progress » d'une même lecture. */
  progressIntervalMs: number;
  ignoredDeviceIds?: ReadonlySet<string>;
  /**
   * Date des arrêts (session ou média disparus), `now` par défaut. Sert quand l'état est redemandé
   * à Jellyfin après un silence : rien n'a été signalé depuis le dernier état reçu, l'arrêt est donc
   * daté de ce dernier état, et non de la vérification, quelques minutes plus tard.
   */
  stoppedAt?: Date;
}

/** Événement déduit et session Jellyfin dont il provient (état courant, ou dernier état connu pour une fin). */
export interface PlaybackObservation {
  event: RawPlaybackEventInput;
  session: MediaServerSession;
}

export interface DiffResult {
  events: RawPlaybackEventInput[];
  observations: PlaybackObservation[];
  state: Map<string, TrackedPlayback>;
}

const TRANSCODING_FIELDS = [
  'VideoCodec',
  'AudioCodec',
  'Container',
  'IsVideoDirect',
  'IsAudioDirect',
  'Width',
  'Height',
  'AudioChannels',
  'HardwareAccelerationType',
] as const;

/**
 * Signature du flux : méthode de lecture et caractéristiques stables du transcodage. Les valeurs
 * qui varient en continu (pourcentage de transcodage, débit instantané…) en sont exclues.
 */
export function streamSignature(session: MediaServerSession): string {
  const transcoding = session.transcoding;
  const stable =
    transcoding && typeof transcoding === 'object'
      ? TRANSCODING_FIELDS.map((field) => (transcoding as Record<string, unknown>)[field] ?? null)
      : null;
  return JSON.stringify([session.playState?.playMethod ?? null, stable]);
}

function track(session: MediaServerSession, itemId: string, nowMs: number): TrackedPlayback {
  return {
    jellyfinSessionId: session.id,
    itemId,
    userId: session.userId,
    deviceId: session.deviceId,
    isPaused: session.playState?.isPaused ?? false,
    playMethod: session.playState?.playMethod ?? null,
    streamSignature: streamSignature(session),
    positionTicks: session.playState?.positionTicks ?? null,
    lastEventAtMs: nowMs,
    raw: session.raw,
    session,
  };
}

function eventFrom(
  playback: TrackedPlayback,
  type: RawPlaybackEventInput['type'],
  now: Date,
  source: MediaSource,
  payload: unknown,
): RawPlaybackEventInput {
  return {
    type,
    source,
    occurredAt: now,
    receivedAt: now,
    jellyfinSessionId: playback.jellyfinSessionId,
    userId: playback.userId,
    itemId: playback.itemId,
    deviceId: playback.deviceId,
    positionTicks: playback.positionTicks,
    isPaused: playback.isPaused,
    playMethod: playback.playMethod,
    payload,
  };
}

/** Fin d'une lecture : dernier état connu, conservé dans les données d'origine. */
function endEvent(
  playback: TrackedPlayback,
  type: 'stop' | 'item_change',
  now: Date,
  source: MediaSource,
): RawPlaybackEventInput {
  return eventFrom(playback, type, now, source, {
    derived: type === 'stop' ? 'session_disparue' : 'media_change',
    lastKnownSession: playback.raw,
  });
}

export function diffSessions(
  previous: TrackerState,
  sessions: readonly MediaServerSession[],
  now: Date,
  options: DiffOptions,
): DiffResult {
  const nowMs = now.getTime();
  const ignored = options.ignoredDeviceIds ?? OWN_DEVICE_IDS;
  const observations: PlaybackObservation[] = [];
  const push = (event: RawPlaybackEventInput, from: MediaServerSession) => observations.push({ event, session: from });
  const state = new Map<string, TrackedPlayback>();

  for (const session of sessions) {
    const itemId = session.nowPlaying?.itemId;
    if (!itemId || !session.id || state.has(session.id)) continue;
    if (session.deviceId && ignored.has(session.deviceId)) continue;

    const current = track(session, itemId, nowMs);
    const before = previous.get(session.id);

    if (!before) {
      push(eventFrom(current, 'start', now, options.source, session.raw), session);
      state.set(session.id, current);
      continue;
    }

    if (before.itemId !== current.itemId) {
      push(endEvent(before, 'item_change', now, options.source), before.session);
      push(eventFrom(current, 'start', now, options.source, session.raw), session);
      state.set(session.id, current);
      continue;
    }

    let emitted = false;
    if (before.isPaused !== current.isPaused) {
      push(eventFrom(current, current.isPaused ? 'pause' : 'resume', now, options.source, session.raw), session);
      emitted = true;
    }
    if (before.streamSignature !== current.streamSignature) {
      push(eventFrom(current, 'stream_change', now, options.source, session.raw), session);
      emitted = true;
    }
    if (
      !emitted &&
      !current.isPaused &&
      current.positionTicks !== before.positionTicks &&
      nowMs - before.lastEventAtMs >= options.progressIntervalMs
    ) {
      // Progression : la position, l'état de pause et la méthode sont dans leurs colonnes ; la copie
      // complète de la session (≈ 8 Ko, quasi identique d'une progression à l'autre) n'est pas conservée.
      push(eventFrom(current, 'progress', now, options.source, undefined), session);
      emitted = true;
    }
    state.set(session.id, { ...current, lastEventAtMs: emitted ? nowMs : before.lastEventAtMs });
  }

  for (const [sessionId, before] of previous) {
    if (state.has(sessionId)) continue;
    const stop = endEvent(before, 'stop', options.stoppedAt ?? now, options.source);
    push({ ...stop, receivedAt: now }, before.session);
  }
  return { events: observations.map((o) => o.event), observations, state };
}
