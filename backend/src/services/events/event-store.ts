import type { Logger } from '../../lib/logger.js';
import type { InsertEventResult, PlaybackEventRepository } from '../../repositories/playback-event.repository.js';
import { normalizeEvent, type NormalizedPlaybackEvent, type RawPlaybackEventInput } from './raw-event.js';

/**
 * Enregistrement des événements bruts de lecture.
 *
 * - Aucun filtre : une lecture de 2 secondes produit ses événements comme les autres.
 * - Déduplication par empreinte (`event_uid`, clé unique en base).
 * - Ordre d'arrivée préservé : les écritures sont sérialisées.
 * - Base momentanément indisponible : les événements sont gardés dans une file en mémoire
 *   (bornée) et réécrits dès que possible, avant tout nouvel événement.
 */

export type RecordResult =
  | InsertEventResult
  | { status: 'rejected'; reason: string }
  | { status: 'pending' };

export interface EventStoreStats {
  received: number;
  inserted: number;
  duplicates: number;
  rejected: number;
  /** Événements en attente d'écriture (base indisponible). */
  pending: number;
  /** Événements perdus parce que la file d'attente était pleine. */
  dropped: number;
  failedWrites: number;
  lastInsertedAt: Date | null;
  lastError: { message: string; at: Date } | null;
}

export interface EventStoreOptions {
  maxPending?: number;
  now?: () => Date;
}

export class EventStore {
  private readonly pending: NormalizedPlaybackEvent[] = [];
  private readonly maxPending: number;
  private readonly now: () => Date;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly stats: Omit<EventStoreStats, 'pending'> = {
    received: 0,
    inserted: 0,
    duplicates: 0,
    rejected: 0,
    dropped: 0,
    failedWrites: 0,
    lastInsertedAt: null,
    lastError: null,
  };

  constructor(
    private readonly repository: Pick<PlaybackEventRepository, 'insert'>,
    private readonly logger: Logger,
    options: EventStoreOptions = {},
  ) {
    this.maxPending = options.maxPending ?? 10_000;
    this.now = options.now ?? (() => new Date());
  }

  /** Enregistre un événement (écritures sérialisées, dans l'ordre d'appel). */
  record(event: RawPlaybackEventInput): Promise<RecordResult> {
    return this.serialize(() => this.recordNow(event));
  }

  /** Réessaie d'écrire les événements en attente. Renvoie le nombre d'événements encore en attente. */
  flushPending(): Promise<number> {
    return this.serialize(async () => {
      await this.drainPending();
      return this.pending.length;
    });
  }

  getStats(): EventStoreStats {
    return { ...this.stats, pending: this.pending.length };
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async recordNow(event: RawPlaybackEventInput): Promise<RecordResult> {
    this.stats.received += 1;
    const normalized = normalizeEvent(event, this.now());
    if ('error' in normalized) {
      this.stats.rejected += 1;
      this.logger.warn({ reason: normalized.error, type: event.type, source: event.source }, 'événement brut inexploitable');
      return { status: 'rejected', reason: normalized.error };
    }

    // Les événements en attente passent d'abord, pour conserver l'ordre d'arrivée.
    if (!(await this.drainPending())) {
      this.enqueue(normalized);
      return { status: 'pending' };
    }
    try {
      return this.count(await this.repository.insert(normalized));
    } catch (error) {
      this.onWriteFailure(error);
      this.enqueue(normalized);
      return { status: 'pending' };
    }
  }

  /** Écrit la file d'attente dans l'ordre ; s'arrête à la première erreur. Renvoie `true` si elle est vide. */
  private async drainPending(): Promise<boolean> {
    while (this.pending.length > 0) {
      const next = this.pending[0];
      if (!next) break;
      try {
        this.count(await this.repository.insert(next));
        this.pending.shift();
      } catch (error) {
        this.onWriteFailure(error);
        return false;
      }
    }
    return true;
  }

  private count(result: InsertEventResult): InsertEventResult {
    if (result.status === 'inserted') {
      this.stats.inserted += 1;
      this.stats.lastInsertedAt = this.now();
    } else {
      this.stats.duplicates += 1;
    }
    return result;
  }

  private enqueue(event: NormalizedPlaybackEvent): void {
    if (this.pending.length >= this.maxPending) {
      this.pending.shift();
      this.stats.dropped += 1;
      this.logger.error({ maxPending: this.maxPending }, "file d'attente des événements pleine : l'événement le plus ancien est perdu");
    }
    this.pending.push(event);
  }

  private onWriteFailure(error: unknown): void {
    this.stats.failedWrites += 1;
    const message = error instanceof Error ? error.message : String(error);
    this.stats.lastError = { message, at: this.now() };
    this.logger.error({ err: error, pending: this.pending.length }, "échec d'écriture d'un événement brut : mis en attente");
  }
}
