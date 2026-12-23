import { createHash } from 'node:crypto';
import type { MediaSource, PlaybackEventType } from '../../db/schema.js';

/**
 * Événement brut de lecture, tel que reçu ou déduit (démarrage, pause, reprise, progression, arrêt…).
 * Règle du projet : un événement n'est JAMAIS filtré (ni par durée, ni par type de média) ; les
 * seuils statistiques s'appliquent bien plus tard, dans une couche séparée.
 */
export interface RawPlaybackEventInput {
  type: PlaybackEventType;
  source: MediaSource;
  occurredAt: Date;
  /** Par défaut : l'instant d'enregistrement. */
  receivedAt?: Date;
  jellyfinSessionId?: string | null;
  userId?: string | null;
  itemId?: string | null;
  deviceId?: string | null;
  positionTicks?: number | null;
  isPaused?: boolean | null;
  playMethod?: string | null;
  /** Données d'origine (session Jellyfin, ligne Jellystat…), conservées intégralement en JSON. */
  payload?: unknown;
  /** Session reconstituée, si déjà connue (phase 7). */
  sessionId?: number | null;
  /**
   * Clé de déduplication explicite (ex. `jellystat:<Id>` pour l'import). À défaut, elle est
   * calculée à partir de l'état observé (voir `computeEventUid`).
   */
  dedupKey?: string;
}

/** Ligne prête à être insérée : valeurs conformes aux types des colonnes. */
export interface NormalizedPlaybackEvent {
  eventUid: string;
  type: PlaybackEventType;
  source: MediaSource;
  occurredAt: Date;
  receivedAt: Date;
  jellyfinSessionId: string | null;
  userId: string | null;
  itemId: string | null;
  deviceId: string | null;
  positionTicks: number | null;
  isPaused: boolean | null;
  playMethod: string | null;
  payloadJson: string | null;
  sessionId: number | null;
}

export const EVENT_TYPES = [
  'start', 'pause', 'resume', 'progress', 'stop', 'item_change', 'stream_change', 'gap', 'imported',
] as const satisfies readonly PlaybackEventType[];
export const EVENT_SOURCES = ['websocket', 'polling', 'activity_log', 'jellystat_import', 'demo'] as const satisfies readonly MediaSource[];

const JELLYFIN_ID = /^[0-9a-f]{32}$/;
const ASCII_TOKEN = /^[\x21-\x7e]+$/;

/** Identifiant Jellyfin normalisé (32 hex minuscules) ou `null` si la valeur n'en est pas un. */
export function normalizeId(value: string | null | undefined): string | null {
  if (!value) return null;
  const id = value.replaceAll('-', '').toLowerCase();
  return JELLYFIN_ID.test(id) && id !== '0'.repeat(32) ? id : null;
}

function asciiOrNull(value: string | null | undefined, maxLength: number): string | null {
  if (!value || value.length > maxLength || !ASCII_TOKEN.test(value)) return null;
  return value;
}

function textOrNull(value: string | null | undefined, maxLength: number): string | null {
  if (!value) return null;
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

/** Sérialise les données d'origine ; une valeur non sérialisable est remplacée par une trace explicite. */
export function serializePayload(payload: unknown): string | null {
  if (payload === undefined || payload === null) return null;
  try {
    return JSON.stringify(payload, (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value));
  } catch (error) {
    return JSON.stringify({ _nonSerialisable: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * Empreinte de déduplication : le même état reçu deux fois (WebSocket puis polling, reconnexion,
 * redémarrage) produit la même empreinte, donc une seule ligne. La source n'en fait volontairement
 * pas partie. L'instant est arrondi à la seconde.
 */
export function computeEventUid(event: RawPlaybackEventInput): string {
  const key =
    event.dedupKey ??
    [
      event.jellyfinSessionId ?? '',
      normalizeId(event.itemId) ?? event.itemId ?? '',
      event.type,
      event.positionTicks ?? '',
      event.isPaused === null || event.isPaused === undefined ? '' : String(event.isPaused),
      Math.floor(event.occurredAt.getTime() / 1000),
    ].join('|');
  return createHash('sha1').update(key, 'utf8').digest('hex');
}

/**
 * Convertit un événement en ligne conforme au schéma SANS jamais le rejeter pour une valeur
 * inattendue : la valeur hors format est mise à `null` dans sa colonne et reste intacte dans
 * le JSON d'origine. Seuls un type, une source ou une date invalides rendent l'événement inexploitable.
 */
export function normalizeEvent(event: RawPlaybackEventInput, now: Date): NormalizedPlaybackEvent | { error: string } {
  if (!(EVENT_TYPES as readonly string[]).includes(event.type)) return { error: `type d'événement inconnu : ${String(event.type)}` };
  if (!(EVENT_SOURCES as readonly string[]).includes(event.source)) return { error: `source inconnue : ${String(event.source)}` };
  if (!(event.occurredAt instanceof Date) || Number.isNaN(event.occurredAt.getTime())) {
    return { error: "date de l'événement invalide" };
  }
  const position = event.positionTicks;
  return {
    eventUid: computeEventUid(event),
    type: event.type,
    source: event.source,
    occurredAt: event.occurredAt,
    receivedAt: event.receivedAt ?? now,
    jellyfinSessionId: asciiOrNull(event.jellyfinSessionId, 64),
    userId: normalizeId(event.userId),
    itemId: normalizeId(event.itemId),
    deviceId: textOrNull(event.deviceId, 255),
    positionTicks: typeof position === 'number' && Number.isSafeInteger(position) && position >= 0 ? position : null,
    isPaused: typeof event.isPaused === 'boolean' ? event.isPaused : null,
    playMethod: asciiOrNull(event.playMethod, 20),
    payloadJson: serializePayload(event.payload),
    sessionId: event.sessionId ?? null,
  };
}
