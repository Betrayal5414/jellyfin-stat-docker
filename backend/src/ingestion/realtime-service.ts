import type { DataSource } from '../config/env.js';
import type { MediaSource } from '../db/schema.js';
import type { JellyfinConnection } from '../integrations/jellyfin/http-client.js';
import type { SessionSocketHandlers } from '../integrations/jellyfin/session-socket.js';
import { capabilitiesFor } from '../integrations/jellyfin/version.js';
import type { MediaServerClient, MediaServerSession } from '../integrations/media-server.js';
import type { Logger } from '../lib/logger.js';
import type { EventStore } from '../services/events/event-store.js';
import { diffSessions, type PlaybackObservation, type TrackedPlayback } from './session-diff.js';
import type { ApiMessageKey, ApiMessageParams } from '@contracts';
import { serverMessage } from '../http/messages.js';
import { MessageError } from '../lib/message-error.js';

/** Constructeur de sessions (phase 7) ; facultatif pour garder le suivi testable isolément. */
export interface SessionBuilderLike {
  readonly openCount: number;
  handle(observation: PlaybackObservation, eventId: number): Promise<void>;
  afterSnapshot(): Promise<void>;
  interruptAll(lastSeenAt: Date): Promise<void>;
}

/**
 * Supervision du suivi en temps réel des lectures.
 *
 * - Jellyfin ≥ 10.11 : abonnement WebSocket aux sessions ; reconnexion avec délai croissant.
 * - Après N échecs WebSocket consécutifs (ou Jellyfin < 10.11) : polling de /Sessions
 *   (rapide s'il y a des lectures, lent sinon) ; nouvelle tentative WebSocket périodique.
 * - Mode démonstration : polling du DemoClient.
 * - Chaque état reçu passe, un par un, par le moteur de différences ; les événements obtenus
 *   sont enregistrés par l'EventStore (sans filtre, dédupliqués). L'état suivi est conservé lors
 *   des changements de mode : pas de faux démarrage en passant du WebSocket au polling.
 * - Silence prolongé pendant une lecture : l'état des sessions est redemandé à Jellyfin. Les
 *   lectures ne sont closes comme interrompues que s'il ne répond pas (voir `checkConnectionLoss`).
 */

export type RealtimeMode = 'idle' | 'websocket' | 'polling';

export interface RealtimeStatus {
  mode: RealtimeMode;
  connected: boolean;
  activePlaybacks: number;
  lastSnapshotAt: Date | null;
  lastError: string | null;
  /** Clé de la dernière erreur (traduite par l'interface) ; absente pour une erreur technique. */
  lastErrorKey?: ApiMessageKey;
  lastErrorParams?: ApiMessageParams;
  websocketFailures: number;
  /** Explication de l'état courant, en anglais (non configuré, repli sur le polling…). */
  detail: string | null;
  /** Clé de cette explication (traduite par l'interface) ; absente pour une erreur technique. */
  detailKey?: ApiMessageKey;
  detailParams?: ApiMessageParams;
}

/** Dernière erreur : texte anglais, et sa clé quand elle est connue. */
function lastErrorOf(error: unknown): Pick<RealtimeStatus, 'lastError' | 'lastErrorKey' | 'lastErrorParams'> {
  if (error instanceof MessageError) return { lastError: error.message, lastErrorKey: error.key, lastErrorParams: error.params };
  return { lastError: error instanceof Error ? error.message : String(error), lastErrorKey: undefined, lastErrorParams: undefined };
}

/** Explication connue de l'état : texte anglais, clé et valeurs. */
function explained(key: ApiMessageKey, params?: ApiMessageParams): Pick<RealtimeStatus, 'detail' | 'detailKey' | 'detailParams'> {
  return { detail: serverMessage(key, params), detailKey: key, detailParams: params };
}

export interface RealtimeOptions {
  pollActiveMs: number;
  pollIdleMs: number;
  progressIntervalMs: number;
  reconnectBaseMs: number;
  reconnectMaxMs: number;
  maxWebsocketFailures: number;
  websocketRetryMs: number;
  notConfiguredRetryMs: number;
  /** Fréquence de vérification d'une perte de contact prolongée avec Jellyfin. */
  lossCheckMs: number;
  /** Sans aucun état reçu depuis ce délai, les sessions ouvertes sont closes comme interrompues. */
  lostAfterMs: number;
}

export const DEFAULT_REALTIME_OPTIONS: Readonly<RealtimeOptions> = {
  pollActiveMs: 2_000,
  pollIdleMs: 10_000,
  progressIntervalMs: 30_000,
  reconnectBaseMs: 1_000,
  reconnectMaxMs: 60_000,
  maxWebsocketFailures: 3,
  websocketRetryMs: 5 * 60_000,
  notConfiguredRetryMs: 60_000,
  lossCheckMs: 60_000,
  lostAfterMs: 5 * 60_000,
};

export interface SessionSocketLike {
  connect(): Promise<void>;
  close(): void;
}

export interface RealtimeDependencies {
  dataSource: DataSource;
  getConnection: () => Promise<JellyfinConnection>;
  createClient: (connection: JellyfinConnection) => MediaServerClient;
  createDemoClient: () => MediaServerClient;
  createSocket: (connection: JellyfinConnection, handlers: SessionSocketHandlers) => SessionSocketLike;
  eventStore: Pick<EventStore, 'record'>;
  sessionBuilder?: SessionBuilderLike;
  logger: Logger;
  now?: () => Date;
  options?: Partial<RealtimeOptions>;
}

/** Délai avant la n-ième reconnexion : exponentiel, plafonné, avec une part aléatoire (±20 %). */
export function reconnectDelay(failures: number, baseMs: number, maxMs: number, random: () => number = Math.random): number {
  const exponential = Math.min(maxMs, baseMs * 2 ** Math.max(0, failures - 1));
  return Math.round(exponential * (0.8 + random() * 0.4));
}

export class RealtimeService {
  private readonly options: RealtimeOptions;
  private readonly now: () => Date;
  private state: Map<string, TrackedPlayback> = new Map();
  private processing: Promise<void> = Promise.resolve();
  private running = false;
  private generation = 0;
  private socket: SessionSocketLike | null = null;
  private pollingClient: MediaServerClient | null = null;
  private pollingSource: MediaSource = 'polling';
  /** Client de la connexion courante et source de ses états : sert à vérifier l'état après un silence. */
  private client: { instance: MediaServerClient; source: MediaSource } | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private lossTimer: NodeJS.Timeout | null = null;
  private startedAt: Date | null = null;
  private status: RealtimeStatus = {
    mode: 'idle',
    connected: false,
    activePlaybacks: 0,
    lastSnapshotAt: null,
    lastError: null,
    websocketFailures: 0,
    ...explained('realtime.stopped'),
  };

  constructor(private readonly deps: RealtimeDependencies) {
    this.options = { ...DEFAULT_REALTIME_OPTIONS, ...deps.options };
    this.now = deps.now ?? (() => new Date());
  }

  /** Attend la fin de tous les traitements en cours (états reçus, interruptions). */
  whenIdle(): Promise<void> {
    return this.processing;
  }

  getStatus(): RealtimeStatus {
    return { ...this.status };
  }

  /** Lectures en cours d'après le dernier état reçu de Jellyfin (dernier état connu de chaque session). */
  getPlaybacks(): TrackedPlayback[] {
    return [...this.state.values()];
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAt = this.now();
    this.lossTimer = setInterval(() => void this.checkConnectionLoss(), this.options.lossCheckMs);
    void this.bootstrap(this.generation);
  }

  /** Arrête toute activité et attend la fin du traitement en cours. */
  async stop(): Promise<void> {
    this.running = false;
    this.generation += 1;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    this.pollingClient = null;
    this.client = null;
    this.status = { ...this.status, mode: 'idle', connected: false, ...explained('realtime.stopped') };
    await this.processing;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Oublie les lectures suivies (suivi arrêté), comme au démarrage du backend : utilisé après une
   * restauration, la base ne connaissant plus forcément ces lectures.
   */
  forgetState(): void {
    if (this.running) return;
    this.state = new Map();
    this.status = { ...this.status, activePlaybacks: 0, lastSnapshotAt: null };
  }

  /** À appeler quand la connexion Jellyfin change : reprend avec la nouvelle configuration (si le suivi tournait). */
  async restart(): Promise<void> {
    if (!this.running) return;
    await this.stop();
    this.status.websocketFailures = 0;
    this.start();
  }

  // --- Démarrage et choix du mode ------------------------------------------------------------

  private async bootstrap(generation: number): Promise<void> {
    if (!this.isCurrent(generation)) return;
    if (this.deps.dataSource === 'demo') {
      this.startPolling(this.deps.createDemoClient(), 'demo', generation, { key: 'realtime.demo' });
      return;
    }

    let connection: JellyfinConnection;
    try {
      connection = await this.deps.getConnection();
    } catch (error) {
      this.setIdle(error);
      this.schedule(() => this.bootstrap(generation), this.options.notConfiguredRetryMs, generation);
      return;
    }

    const client = this.deps.createClient(connection);
    this.client = { instance: client, source: 'polling' };
    let websocketSupported = true;
    try {
      websocketSupported = capabilitiesFor((await client.getServerInfo()).version).sessionsWebSocket;
    } catch (error) {
      this.status = { ...this.status, ...lastErrorOf(error) };
    }
    if (!this.isCurrent(generation)) return;

    if (websocketSupported) {
      await this.connectWebsocket(connection, client, generation);
    } else {
      this.startPolling(client, 'polling', generation, { key: 'realtime.pollingNoWebsocket' });
    }
  }

  private async connectWebsocket(connection: JellyfinConnection, client: MediaServerClient, generation: number): Promise<void> {
    if (!this.isCurrent(generation)) return;
    const socket = this.deps.createSocket(connection, {
      onSessions: (sessions, receivedAt) => {
        if (this.isCurrent(generation)) this.enqueueSnapshot(sessions, 'websocket', receivedAt);
      },
      onClose: (reason) => {
        if (!this.isCurrent(generation) || this.socket !== socket) return;
        this.socket = null;
        this.onWebsocketFailure(new Error(`WebSocket ${reason}`), connection, client, generation);
      },
    });
    try {
      await socket.connect();
    } catch (error) {
      socket.close();
      this.onWebsocketFailure(error, connection, client, generation);
      return;
    }
    if (!this.isCurrent(generation)) {
      socket.close();
      return;
    }
    this.socket = socket;
    this.stopPolling();
    this.status = { ...this.status, mode: 'websocket', connected: true, websocketFailures: 0, ...explained('realtime.websocket') };
    this.deps.logger.info('real-time tracking: Jellyfin WebSocket connected');
  }

  private onWebsocketFailure(error: unknown, connection: JellyfinConnection, client: MediaServerClient, generation: number): void {
    const failures = this.status.websocketFailures + 1;
    const lastError = lastErrorOf(error);
    this.status = { ...this.status, connected: this.pollingClient !== null, websocketFailures: failures, ...lastError };
    this.deps.logger.warn({ failures, err: lastError.lastError }, 'Jellyfin WebSocket unavailable');

    if (failures >= this.options.maxWebsocketFailures) {
      if (!this.pollingClient) {
        this.startPolling(client, 'polling', generation, { key: 'realtime.pollingAfterFailures', params: { failures } });
      }
      this.schedule(() => this.connectWebsocket(connection, client, generation), this.options.websocketRetryMs, generation);
    } else {
      const delay = reconnectDelay(failures, this.options.reconnectBaseMs, this.options.reconnectMaxMs);
      this.schedule(() => this.connectWebsocket(connection, client, generation), delay, generation);
    }
  }

  // --- Polling --------------------------------------------------------------------------------

  private startPolling(client: MediaServerClient, source: MediaSource, generation: number, reason: { key: ApiMessageKey; params?: ApiMessageParams }): void {
    this.pollingClient = client;
    this.pollingSource = source;
    this.client = { instance: client, source };
    const detail = explained(reason.key, reason.params);
    this.status = { ...this.status, mode: 'polling', connected: true, ...detail };
    this.deps.logger.info({ detail: detail.detail }, 'real-time tracking: polling');
    void this.poll(generation);
  }

  private stopPolling(): void {
    this.pollingClient = null;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private async poll(generation: number): Promise<void> {
    const client = this.pollingClient;
    if (!client || !this.isCurrent(generation)) return;
    let delay = this.options.pollIdleMs;
    try {
      const sessions = await client.getSessions();
      if (this.pollingClient !== client || !this.isCurrent(generation)) return;
      this.enqueueSnapshot(sessions, this.pollingSource, this.now());
      await this.processing;
      if (this.status.activePlaybacks > 0) delay = this.options.pollActiveMs;
    } catch (error) {
      this.status = { ...this.status, ...lastErrorOf(error) };
      this.deps.logger.warn({ err: this.status.lastError }, 'Jellyfin sessions query failed');
    }
    if (this.pollingClient === client && this.isCurrent(generation)) {
      this.pollTimer = setTimeout(() => void this.poll(generation), delay);
    }
  }

  // --- Traitement des états -------------------------------------------------------------------

  private enqueueSnapshot(sessions: MediaServerSession[], source: MediaSource, receivedAt: Date): void {
    this.processing = this.processing
      .then(() => this.process(sessions, source, receivedAt))
      .catch((error: unknown) => this.deps.logger.error({ err: error }, 'processing a session state failed'));
  }

  private async process(sessions: MediaServerSession[], source: MediaSource, receivedAt: Date, stoppedAt?: Date): Promise<void> {
    const { observations, state } = diffSessions(this.state, sessions, receivedAt, {
      source,
      progressIntervalMs: this.options.progressIntervalMs,
      stoppedAt,
    });
    this.state = state;
    this.status.lastSnapshotAt = receivedAt;
    this.status.activePlaybacks = state.size;
    const builder = this.deps.sessionBuilder;
    for (const observation of observations) {
      const result = await this.deps.eventStore.record(observation.event);
      // Seuls les événements nouveaux alimentent les sessions : un doublon n'est jamais compté deux fois.
      if (builder && result.status === 'inserted') {
        await builder.handle(observation, result.id).catch((error: unknown) =>
          this.deps.logger.error({ err: error, type: observation.event.type }, 'session update failed'),
        );
      }
    }
    await builder?.afterSnapshot().catch((error: unknown) => this.deps.logger.error({ err: error }, 'closing orphan sessions failed'));
  }

  /**
   * Silence prolongé : aucun état reçu depuis `lostAfterMs` alors que des lectures sont suivies.
   *
   * Un silence n'est pas forcément une perte de contact : par WebSocket, Jellyfin n'envoie rien tant
   * que rien ne change sur le serveur. Wholphin, par exemple, signale l'arrêt en fin de film sans
   * que le dernier état envoyé le montre (constaté le 19/12/2026). L'état des sessions est donc
   * redemandé à Jellyfin et traité comme un état reçu : une lecture disparue est close comme arrêtée,
   * datée du dernier état reçu ; une lecture toujours là reste ouverte.
   *
   * Seulement si Jellyfin ne répond pas : les sessions ouvertes sont closes comme interrompues et
   * l'état suivi est réinitialisé (une lecture toujours en cours au retour de Jellyfin ouvrira une
   * nouvelle session).
   */
  checkConnectionLoss(): Promise<void> {
    const builder = this.deps.sessionBuilder;
    if (!this.running || !builder || this.silentSince() === null) return Promise.resolve();
    if (builder.openCount === 0 && this.state.size === 0) return Promise.resolve();
    const generation = this.generation;
    this.processing = this.processing
      .then(async () => {
        // Un état a pu arriver pendant l'attente des traitements précédents.
        const reference = this.silentSince();
        if (!this.isCurrent(generation) || reference === null) return;
        if (await this.verifySessions(reference, generation)) return;
        this.deps.logger.warn({ lastSeenAt: reference }, 'no news from Jellyfin: open sessions closed as interrupted');
        await builder.interruptAll(reference);
        this.state = new Map();
        this.status.activePlaybacks = 0;
      })
      .catch((error: unknown) => this.deps.logger.error({ err: error }, 'interrupting sessions failed'));
    return this.processing;
  }

  /** Date du dernier état reçu (ou du démarrage) si elle remonte à plus de `lostAfterMs`, sinon `null`. */
  private silentSince(): Date | null {
    const reference = this.status.lastSnapshotAt ?? this.startedAt;
    if (!reference || this.now().getTime() - reference.getTime() <= this.options.lostAfterMs) return null;
    return reference;
  }

  /**
   * Redemande l'état des sessions à Jellyfin après un silence et le traite (appelé depuis la file
   * des traitements). `true` si Jellyfin a répondu (ou si le suivi s'est arrêté entre-temps).
   */
  private async verifySessions(lastSeenAt: Date, generation: number): Promise<boolean> {
    const client = this.client;
    if (!client) return false;
    this.deps.logger.info({ lastSeenAt }, 'no news from Jellyfin during playback: session state requested again');
    let sessions: MediaServerSession[];
    try {
      sessions = await client.instance.getSessions();
    } catch (error) {
      this.status = { ...this.status, ...lastErrorOf(error) };
      this.deps.logger.warn({ err: this.status.lastError }, 'Jellyfin sessions query failed');
      return false;
    }
    if (!this.isCurrent(generation)) return true;
    await this.process(sessions, client.source, this.now(), lastSeenAt);
    return true;
  }

  // --- Outils ---------------------------------------------------------------------------------

  private isCurrent(generation: number): boolean {
    return this.running && generation === this.generation;
  }

  private setIdle(error: unknown): void {
    const detail =
      error instanceof MessageError
        ? explained(error.key, error.params)
        : { detail: error instanceof Error ? error.message : String(error), detailKey: undefined, detailParams: undefined };
    this.status = { ...this.status, mode: 'idle', connected: false, ...detail };
  }

  private schedule(task: () => Promise<void>, delayMs: number, generation: number): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.isCurrent(generation)) void task();
    }, delayMs);
  }

  private clearTimers(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.lossTimer) clearInterval(this.lossTimer);
    this.pollTimer = null;
    this.retryTimer = null;
    this.lossTimer = null;
  }
}
