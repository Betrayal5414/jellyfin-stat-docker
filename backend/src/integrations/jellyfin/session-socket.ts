import WebSocket from 'ws';
import { z } from 'zod';
import type { Logger } from '../../lib/logger.js';
import type { MediaServerSession } from '../media-server.js';
import { buildAuthorizationHeader, jellyfinUrl, type JellyfinClientIdentity } from './authorization.js';
import type { JellyfinConnection } from './http-client.js';
import { mapSession, sessionListSchema } from './jellyfin-client.js';

/**
 * Abonnement WebSocket aux sessions Jellyfin (vérifié dans le code source de Jellyfin 12.4) :
 * - URL `ws(s)://<serveur>[/sous-chemin]/socket`, clé API dans l'en-tête Authorization ;
 * - message client `{"MessageType":"SessionsStart","Data":"0,1500"}` : Jellyfin envoie alors l'état
 *   complet des sessions toutes les 1,5 s, et immédiatement à chaque démarrage ou arrêt de lecture ;
 * - maintien de connexion : Jellyfin envoie `ForceKeepAlive` (délai de 60 s) ; le client doit
 *   envoyer `{"MessageType":"KeepAlive"}` régulièrement, sinon la connexion est fermée.
 */

const messageSchema = z.object({ MessageType: z.string(), Data: z.unknown().optional() }).loose();

export interface SessionSocketHandlers {
  onSessions(sessions: MediaServerSession[], receivedAt: Date): void;
  onClose(reason: string): void;
}

export interface SessionSocketOptions {
  keepAliveMs?: number;
  sessionsIntervalMs?: number;
  connectTimeoutMs?: number;
}

export function socketUrl(baseUrl: string): string {
  return jellyfinUrl(baseUrl, 'socket').replace(/^http/i, 'ws');
}

export class JellyfinSessionSocket {
  private socket: WebSocket | null = null;
  private keepAliveTimer: NodeJS.Timeout | null = null;
  private closedByClient = false;

  constructor(
    private readonly connection: JellyfinConnection,
    private readonly identity: JellyfinClientIdentity,
    private readonly handlers: SessionSocketHandlers,
    private readonly logger: Logger,
    private readonly options: SessionSocketOptions = {},
  ) {}

  /** Résout une fois l'abonnement envoyé ; rejette si la connexion échoue. */
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(socketUrl(this.connection.url), {
        headers: { Authorization: buildAuthorizationHeader(this.identity, this.connection.apiKey) },
        handshakeTimeout: this.options.connectTimeoutMs ?? 10_000,
      });
      this.socket = socket;
      let opened = false;

      socket.on('open', () => {
        opened = true;
        this.send({ MessageType: 'SessionsStart', Data: `0,${this.options.sessionsIntervalMs ?? 1500}` });
        this.keepAliveTimer = setInterval(() => this.send({ MessageType: 'KeepAlive' }), this.options.keepAliveMs ?? 30_000);
        resolve();
      });
      socket.on('message', (data) => this.onMessage(data.toString()));
      socket.on('unexpected-response', (_req, res) => {
        reject(new Error(`Connexion WebSocket refusée par Jellyfin (HTTP ${res.statusCode}).`));
        socket.terminate();
      });
      socket.on('error', (error) => {
        if (!opened) reject(error);
      });
      socket.on('close', (code) => {
        this.stopKeepAlive();
        if (opened && !this.closedByClient) this.handlers.onClose(`fermée (code ${code})`);
      });
    });
  }

  close(): void {
    this.closedByClient = true;
    this.stopKeepAlive();
    this.socket?.close();
    this.socket = null;
  }

  private send(message: { MessageType: string; Data?: string }): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private stopKeepAlive(): void {
    if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
    this.keepAliveTimer = null;
  }

  private onMessage(text: string): void {
    let message: z.infer<typeof messageSchema>;
    try {
      message = messageSchema.parse(JSON.parse(text));
    } catch {
      this.logger.warn('message WebSocket Jellyfin illisible, ignoré');
      return;
    }
    switch (message.MessageType) {
      case 'ForceKeepAlive':
        this.send({ MessageType: 'KeepAlive' });
        return;
      case 'Sessions': {
        const parsed = sessionListSchema.safeParse(message.Data);
        if (!parsed.success) {
          this.logger.warn('liste de sessions WebSocket au format inattendu, ignorée');
          return;
        }
        this.handlers.onSessions(parsed.data.map(mapSession), new Date());
        return;
      }
      case 'ServerShuttingDown':
      case 'ServerRestarting':
        this.logger.warn({ messageType: message.MessageType }, 'Jellyfin annonce un arrêt ou un redémarrage');
        return;
      default:
        return; // KeepAlive et autres messages sans intérêt pour le suivi des lectures
    }
  }
}
