import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';

/**
 * Faux serveur Jellyfin (tests uniquement) : reproduit POST /Users/AuthenticateByName et
 * POST /Sessions/Logout, les lectures (GET /Sessions) et l'abonnement WebSocket (/socket), sous un
 * sous-chemin (/jellyfin), comme derrière un proxy inverse.
 */

export interface FakeJellyfinUser {
  name: string;
  password: string;
  id: string;
  isAdministrator: boolean;
}

export interface RecordedRequest {
  method: string;
  path: string;
  authorization: string | undefined;
  body: string;
}

/** Clé API acceptée par le faux serveur pour les appels du backend. */
export const FAKE_JELLYFIN_API_KEY = 'cle-api-valide-0123456789abcdef';

export class FakeJellyfin {
  readonly requests: RecordedRequest[] = [];
  readonly revokedTokens: string[] = [];
  /** Force une réponse 500 sur toutes les routes (Jellyfin en panne). */
  failing = false;
  /** Sessions renvoyées par GET /Sessions et diffusées par WebSocket (format SessionInfoDto). */
  sessions: unknown[] = [];
  /** Images servies par GET /Items/{id}/Images/{type} et GET /UserImage?userId= (clé : « id/type »). */
  images = new Map<string, { contentType: string; data: Buffer }>();
  /** Faux : refuse les connexions WebSocket (pour tester le repli sur le polling). */
  websocketEnabled = true;
  private server: Server | null = null;
  private wss: WebSocketServer | null = null;
  private tokenCounter = 0;

  constructor(private readonly users: readonly FakeJellyfinUser[]) {}

  get url(): string {
    const address = this.server?.address() as AddressInfo | null;
    if (!address) throw new Error('Faux serveur Jellyfin non démarré.');
    return `http://127.0.0.1:${address.port}/jellyfin`;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void readBody(req).then((body) => {
        const path = req.url ?? '';
        this.requests.push({ method: req.method ?? '', path, authorization: req.headers.authorization, body });
        const reply = (status: number, payload?: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(payload === undefined ? undefined : JSON.stringify(payload));
        };

        if (this.failing) return reply(500, { error: 'panne simulée' });

        if (req.method === 'POST' && path === '/jellyfin/Users/AuthenticateByName') {
          const { Username, Pw } = JSON.parse(body) as { Username: string; Pw: string };
          const user = this.users.find((u) => u.name === Username && u.password === Pw);
          if (!user) return reply(401);
          this.tokenCounter += 1;
          return reply(200, {
            AccessToken: `jeton-jellyfin-${this.tokenCounter}`,
            ServerId: 'serveur',
            User: { Id: user.id, Name: user.name, Policy: { IsAdministrator: user.isAdministrator } },
          });
        }

        if (req.method === 'GET' && path.startsWith('/jellyfin/')) {
          const token = decodeURIComponent(/Token="([^"]+)"/.exec(req.headers.authorization ?? '')?.[1] ?? '');
          if (token !== FAKE_JELLYFIN_API_KEY) return reply(401);
          const route = path.split('?')[0];
          if (route === '/jellyfin/System/Info') {
            return reply(200, { Id: '9a99873fede54d4fbb1d1bd53dae96e5', ServerName: 'faux-serveur', Version: '12.4.0', ProductName: 'Jellyfin Server' });
          }
          if (route === '/jellyfin/Sessions') return reply(200, this.sessions);
          const itemImage = /^\/jellyfin\/Items\/([0-9a-f]{32})\/Images\/(\w+)$/.exec(route ?? '');
          const userImage = route === '/jellyfin/UserImage' ? new URL(path, 'http://x').searchParams.get('userId') : null;
          const image = itemImage ? this.images.get(`${itemImage[1]}/${itemImage[2]}`) : userImage ? this.images.get(`${userImage}/Profile`) : undefined;
          if (itemImage || route === '/jellyfin/UserImage') {
            if (!image) return reply(404, { title: 'Item not found.' });
            res.writeHead(200, { 'Content-Type': image.contentType, 'Content-Length': String(image.data.length) });
            return res.end(image.data);
          }
          if (route === '/jellyfin/Users') {
            return reply(
              200,
              this.users.map((u) => ({ Id: u.id, Name: u.name, Policy: { IsAdministrator: u.isAdministrator, IsDisabled: false, IsHidden: false } })),
            );
          }
          return reply(404);
        }

        if (req.method === 'POST' && path === '/jellyfin/Sessions/Logout') {
          const token = /Token="([^"]+)"/.exec(req.headers.authorization ?? '')?.[1];
          if (!token) return reply(401);
          this.revokedTokens.push(decodeURIComponent(token));
          return reply(204);
        }

        return reply(404);
      });
    });
    this.wss = new WebSocketServer({
      server: this.server,
      path: '/jellyfin/socket',
      verifyClient: (info, done) =>
        done(this.websocketEnabled && (info.req.headers.authorization ?? '').includes(`Token="${FAKE_JELLYFIN_API_KEY}"`), 503),
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
  }

  /** Diffuse l'état courant des sessions à tous les abonnés WebSocket. */
  pushSessions(): void {
    for (const client of this.wss?.clients ?? []) client.send(JSON.stringify({ MessageType: 'Sessions', Data: this.sessions }));
  }

  /** Coupe brutalement les connexions WebSocket. */
  dropWebsockets(): void {
    for (const client of this.wss?.clients ?? []) client.terminate();
  }

  get websocketClients(): number {
    return this.wss?.clients.size ?? 0;
  }

  async stop(): Promise<void> {
    this.dropWebsockets();
    await new Promise<void>((resolve) => (this.wss ? this.wss.close(() => resolve()) : resolve()));
    this.wss = null;
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }

  reset(): void {
    this.requests.length = 0;
    this.revokedTokens.length = 0;
    this.failing = false;
    this.sessions = [];
    this.websocketEnabled = true;
    this.images.clear();
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}
