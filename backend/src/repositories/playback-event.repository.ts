import type { Db } from '../db/database.js';
import type { MediaSource, PlaybackEventType } from '../db/schema.js';
import type { NormalizedPlaybackEvent } from '../services/events/raw-event.js';

export type InsertEventResult = { status: 'inserted'; id: number } | { status: 'duplicate'; id: number };

export interface StoredPlaybackEvent {
  id: number;
  eventUid: string;
  sessionId: number | null;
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
  payload: unknown;
}

export interface EventListQuery {
  limit: number;
  /** Pagination par curseur : événements d'identifiant strictement inférieur. */
  beforeId?: number;
  sessionId?: number;
  jellyfinSessionId?: string;
  userId?: string;
  itemId?: string;
  type?: PlaybackEventType;
}

/** Erreur de clé unique MariaDB (ER_DUP_ENTRY, 1062). */
function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'errno' in error && error.errno === 1062;
}

/** Événements bruts (table playback_events). Insertion uniquement : un événement n'est jamais modifié. */
export class PlaybackEventRepository {
  constructor(private readonly db: Db) {}

  /**
   * Insère l'événement ; si son empreinte existe déjà, ne fait rien et renvoie l'identifiant
   * existant. Une insertion simple suivie de la détection de ER_DUP_ENTRY distingue sans
   * ambiguïté un ajout d'un doublon.
   */
  async insert(event: NormalizedPlaybackEvent): Promise<InsertEventResult> {
    try {
      const result = await this.db
        .insertInto('playback_events')
        .values({
          event_uid: event.eventUid,
          session_id: event.sessionId,
          type: event.type,
          source: event.source,
          occurred_at: event.occurredAt,
          received_at: event.receivedAt,
          jellyfin_session_id: event.jellyfinSessionId,
          user_id: event.userId,
          item_id: event.itemId,
          device_id: event.deviceId,
          position_ticks: event.positionTicks,
          is_paused: event.isPaused === null ? null : Number(event.isPaused),
          play_method: event.playMethod,
          payload: event.payloadJson,
        })
        .executeTakeFirstOrThrow();
      return { status: 'inserted', id: Number(result.insertId) };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.db
        .selectFrom('playback_events')
        .select('id')
        .where('event_uid', '=', event.eventUid)
        .executeTakeFirstOrThrow();
      return { status: 'duplicate', id: existing.id };
    }
  }

  async list(query: EventListQuery): Promise<StoredPlaybackEvent[]> {
    let builder = this.db.selectFrom('playback_events').selectAll().orderBy('id', 'desc').limit(query.limit);
    if (query.beforeId !== undefined) builder = builder.where('id', '<', query.beforeId);
    if (query.sessionId !== undefined) builder = builder.where('session_id', '=', query.sessionId);
    if (query.jellyfinSessionId !== undefined) builder = builder.where('jellyfin_session_id', '=', query.jellyfinSessionId);
    if (query.userId !== undefined) builder = builder.where('user_id', '=', query.userId);
    if (query.itemId !== undefined) builder = builder.where('item_id', '=', query.itemId);
    if (query.type !== undefined) builder = builder.where('type', '=', query.type);

    const rows = await builder.execute();
    return rows.map((row) => ({
      id: row.id,
      eventUid: row.event_uid,
      sessionId: row.session_id,
      type: row.type,
      source: row.source,
      occurredAt: row.occurred_at,
      receivedAt: row.received_at,
      jellyfinSessionId: row.jellyfin_session_id,
      userId: row.user_id,
      itemId: row.item_id,
      deviceId: row.device_id,
      positionTicks: row.position_ticks,
      isPaused: row.is_paused === null ? null : row.is_paused === 1,
      playMethod: row.play_method,
      payload: row.payload === null ? null : (JSON.parse(row.payload) as unknown),
    }));
  }
}
