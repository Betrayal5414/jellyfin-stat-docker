import { randomUUID } from 'node:crypto';
import type { SessionEndReason } from '../../db/schema.js';
import type { PlaybackObservation } from '../../ingestion/session-diff.js';
import type { Logger } from '../../lib/logger.js';
import type { CatalogStubRepository } from '../../repositories/catalog-stub.repository.js';
import { accountingPatch, type PlaybackSessionRepository } from '../../repositories/playback-session.repository.js';
import { serializePayload } from '../events/raw-event.js';
import {
  DEFAULT_GAP_OPTIONS,
  advance,
  openSession,
  resumeAfterGap,
  type GapOptions,
  type OpenSession,
} from './session-accounting.js';

/**
 * Reconstruction des sessions de lecture à partir des événements bruts déduits en temps réel.
 *
 * Une session = une lecture continue d'un média dans une session Jellyfin (pauses comprises).
 * - démarrage : ouverture (fiches minimales du catalogue créées si besoin) ;
 * - pause, reprise, progression, changement de qualité : temps et positions mis à jour ;
 * - arrêt ou média suivant : clôture (`stopped` / `item_changed`) ;
 * - redémarrage du backend : la session restée ouverte est reprise si la même lecture continue
 *   (voir `resumeAfterGap`), sinon close avec `backend_restart` au premier état reçu ;
 * - perte prolongée de Jellyfin : sessions closes avec `session_lost`, état `interrupted`.
 * Chaque événement est rattaché à sa session (`playback_events.session_id`). Aucun seuil ici :
 * une lecture de 3 secondes est une session comme une autre.
 */

export interface SessionBuilderDeps {
  sessions: PlaybackSessionRepository;
  catalog: CatalogStubRepository;
  logger: Logger;
  gapOptions?: GapOptions;
  now?: () => Date;
}

export class SessionBuilder {
  /** Sessions ouvertes, par identifiant de session Jellyfin. */
  private readonly open = new Map<string, OpenSession>();
  /** Sessions trouvées ouvertes au démarrage, en attente du premier état reçu. */
  private orphans: Map<string, OpenSession> | null = null;
  private readonly gapOptions: GapOptions;
  private readonly now: () => Date;

  constructor(private readonly deps: SessionBuilderDeps) {
    this.gapOptions = deps.gapOptions ?? DEFAULT_GAP_OPTIONS;
    this.now = deps.now ?? (() => new Date());
  }

  get openCount(): number {
    return this.open.size + (this.orphans?.size ?? 0);
  }

  /** Session ouverte d'une session Jellyfin (y compris une session restée ouverte au démarrage). */
  getOpen(jellyfinSessionId: string): OpenSession | undefined {
    return this.open.get(jellyfinSessionId) ?? this.orphans?.get(jellyfinSessionId);
  }

  /** Charge les sessions restées ouvertes (backend arrêté pendant une lecture). */
  async initialize(): Promise<void> {
    const open = await this.deps.sessions.findOpen();
    this.orphans = new Map(open.map((session) => [session.jellyfinSessionId, session]));
    if (open.length > 0) this.deps.logger.info({ count: open.length }, 'sessions restées ouvertes au démarrage');
  }

  /** Repart de la base (après une restauration) : les sessions ouvertes en mémoire sont oubliées. */
  async reload(): Promise<void> {
    this.open.clear();
    await this.initialize();
  }

  /** Applique un événement nouvellement enregistré (jamais un doublon). */
  async handle(observation: PlaybackObservation, eventId: number): Promise<void> {
    const { event, session } = observation;
    const jellyfinSessionId = event.jellyfinSessionId;
    if (!jellyfinSessionId || !event.itemId) return;

    if (event.type === 'start') {
      await this.start(observation, eventId);
      return;
    }

    let open: OpenSession | null | undefined = this.open.get(jellyfinSessionId);
    if (!open || open.itemId !== event.itemId) {
      if (event.type === 'stop' || event.type === 'item_change') {
        this.deps.logger.warn({ type: event.type }, 'fin de lecture sans session ouverte : événement conservé sans session');
        return;
      }
      // Démarrage manqué (écriture impossible à ce moment-là) : la session commence ici, marquée « trou ».
      open = await this.create(observation, true);
      if (!open) return;
    }

    const { session: next, endReason } = advance(open, event);
    if (endReason) {
      await this.close(next, endReason, event.occurredAt, 'ended');
    } else {
      await this.deps.sessions.update(next.id, {
        ...accountingPatch(next),
        ...(event.type === 'stream_change' ? { transcode_info: serializePayload(session.transcoding) } : {}),
      });
      this.open.set(jellyfinSessionId, next);
    }
    await this.deps.sessions.linkEvent(eventId, next.id);
  }

  /** À appeler après chaque état reçu : clôt les sessions orphelines non reprises. */
  async afterSnapshot(): Promise<void> {
    if (!this.orphans) return;
    const remaining = [...this.orphans.values()];
    this.orphans = null;
    for (const orphan of remaining) {
      await this.close(orphan, 'backend_restart', orphan.lastEventAt, 'ended');
    }
  }

  /**
   * Perte prolongée de Jellyfin : les sessions ouvertes sont closes comme interrompues, à la
   * dernière date où elles ont été observées.
   */
  async interruptAll(lastSeenAt: Date): Promise<void> {
    for (const session of [...this.open.values()]) {
      await this.close(session, 'session_lost', lastSeenAt, 'interrupted');
    }
    await this.afterSnapshot();
  }

  private async start(observation: PlaybackObservation, eventId: number): Promise<void> {
    const { event } = observation;
    const jellyfinSessionId = event.jellyfinSessionId ?? '';

    // Sécurité : une session encore ouverte pour cette session Jellyfin est close d'abord.
    const previous = this.open.get(jellyfinSessionId);
    if (previous) await this.close(previous, 'item_changed', event.occurredAt, 'ended');

    const orphan = this.orphans?.get(jellyfinSessionId);
    if (orphan && orphan.itemId === event.itemId) {
      this.orphans?.delete(jellyfinSessionId);
      const resumed = resumeAfterGap(orphan, event, this.gapOptions);
      await this.deps.sessions.update(resumed.id, accountingPatch(resumed));
      this.open.set(jellyfinSessionId, resumed);
      await this.deps.sessions.linkEvent(eventId, resumed.id);
      this.deps.logger.info({ sessionId: resumed.id, hasGap: resumed.hasGap }, 'session reprise après redémarrage');
      return;
    }

    const created = await this.create(observation, false);
    if (created) await this.deps.sessions.linkEvent(eventId, created.id);
  }

  private async create(observation: PlaybackObservation, hasGap: boolean): Promise<OpenSession | null> {
    const { event, session } = observation;
    const userId = event.userId;
    const nowPlaying = session.nowPlaying;
    if (!userId || !nowPlaying || !event.itemId || !event.jellyfinSessionId) {
      this.deps.logger.warn({ type: event.type }, 'lecture sans utilisateur ou sans média : événement conservé sans session');
      return null;
    }

    const now = this.now();
    await this.deps.catalog.ensureUser({ id: userId, name: session.userName }, now);
    if (session.deviceId) {
      await this.deps.catalog.ensureDevice(
        { id: session.deviceId, name: session.deviceName, client: session.client, appVersion: session.applicationVersion },
        now,
      );
    }
    const { libraryId } = await this.deps.catalog.ensureItem(nowPlaying, now);

    const draft = openSession(0, event.jellyfinSessionId, event.itemId, event, hasGap);
    const id = await this.deps.sessions.insert({
      uid: randomUUID(),
      source: event.source,
      jellyfin_session_id: event.jellyfinSessionId,
      user_id: userId,
      item_id: event.itemId,
      series_id: nowPlaying.seriesId,
      season_id: nowPlaying.seasonId,
      library_id: libraryId,
      device_id: session.deviceId ? session.deviceId.slice(0, 255) : null,
      client: session.client?.slice(0, 255) ?? null,
      app_version: session.applicationVersion?.slice(0, 100) ?? null,
      remote_endpoint: session.remoteEndPoint?.slice(0, 255) ?? null,
      transcode_info: serializePayload(session.transcoding),
      started_at: draft.startedAt,
      runtime_ticks: nowPlaying.runtimeTicks,
      ...accountingPatch(draft),
      state: draft.state,
      last_event_at: draft.lastEventAt,
    });
    const created = { ...draft, id };
    this.open.set(event.jellyfinSessionId, created);
    return created;
  }

  private async close(
    session: OpenSession,
    endReason: SessionEndReason,
    endedAt: Date,
    state: 'ended' | 'interrupted',
  ): Promise<void> {
    // La fin ne peut précéder le début (contrainte de la base).
    const end = endedAt < session.startedAt ? session.startedAt : endedAt;
    await this.deps.sessions.update(session.id, {
      ...accountingPatch(session),
      state,
      end_reason: endReason,
      ended_at: end,
    });
    if (this.open.get(session.jellyfinSessionId)?.id === session.id) this.open.delete(session.jellyfinSessionId);
  }
}
