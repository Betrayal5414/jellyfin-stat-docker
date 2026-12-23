import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { JellyfinSessionSocket, socketUrl } from '../../../src/integrations/jellyfin/session-socket.js';
import type { MediaServerSession } from '../../../src/integrations/media-server.js';
import { createLogger } from '../../../src/lib/logger.js';

const API_KEY = 'cle-api-valide-0123456789abcdef';
const identity = { client: 'Jellyfin Stat', device: 'backend', deviceId: 'jellyfin-stat-backend', version: '0.1.0' };
const logger = createLogger({ level: 'silent', appEnv: 'test' });

interface FakeServer {
  url: string;
  received: unknown[];
  authorization: string | undefined;
  clients: WebSocket[];
  close(): Promise<void>;
}

async function startServer(options: { acceptKey?: string } = {}): Promise<FakeServer> {
  const http: Server = createServer();
  const state: FakeServer = { url: '', received: [], authorization: undefined, clients: [], close: async () => undefined };
  const wss = new WebSocketServer({
    server: http,
    path: '/jellyfin/socket',
    verifyClient: (info, done) => {
      state.authorization = info.req.headers.authorization;
      done(info.req.headers.authorization?.includes(`Token="${options.acceptKey ?? API_KEY}"`) ?? false, 401);
    },
  });
  wss.on('connection', (client) => {
    state.clients.push(client);
    client.on('message', (data) => state.received.push(JSON.parse(data.toString())));
    client.send(JSON.stringify({ MessageType: 'ForceKeepAlive', Data: 60 }));
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  state.url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/jellyfin`;
  state.close = () =>
    new Promise<void>((resolve) => {
      for (const client of wss.clients) client.terminate();
      wss.close(() => http.close(() => resolve()));
    });
  return state;
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition non atteinte');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

describe('JellyfinSessionSocket', () => {
  it("construit l'URL WebSocket à partir de l'URL du serveur", () => {
    expect(socketUrl('https://serveur.exemple/jellyfin/')).toBe('wss://serveur.exemple/jellyfin/socket');
    expect(socketUrl('http://127.0.0.1:8096')).toBe('ws://127.0.0.1:8096/socket');
  });

  it("s'authentifie par en-tête, s'abonne aux sessions et répond au maintien de connexion", async () => {
    const server = await startServer();
    cleanups.push(() => server.close());
    const socket = new JellyfinSessionSocket({ url: server.url, apiKey: API_KEY }, identity, { onSessions: () => undefined, onClose: () => undefined }, logger, { keepAliveMs: 50 });
    cleanups.push(() => socket.close());

    await socket.connect();
    await waitFor(() => server.received.filter((m) => (m as { MessageType: string }).MessageType === 'KeepAlive').length >= 2);

    expect(server.authorization).toContain('Token="cle-api-valide-0123456789abcdef"');
    expect(server.received[0]).toEqual({ MessageType: 'SessionsStart', Data: '0,1500' });
    expect(server.received).toContainEqual({ MessageType: 'KeepAlive' });
  });

  it('convertit les messages « Sessions » et ignore les messages illisibles', async () => {
    const server = await startServer();
    cleanups.push(() => server.close());
    const batches: MediaServerSession[][] = [];
    const socket = new JellyfinSessionSocket({ url: server.url, apiKey: API_KEY }, identity, { onSessions: (s) => batches.push(s), onClose: () => undefined }, logger);
    cleanups.push(() => socket.close());
    await socket.connect();

    const client = server.clients[0];
    client?.send('pas du json');
    client?.send(JSON.stringify({ MessageType: 'Sessions', Data: 'format inattendu' }));
    client?.send(
      JSON.stringify({
        MessageType: 'Sessions',
        MessageId: 'x',
        Data: [{ Id: 's1', UserId: 'AAAAAAAA-BBBB-CCCC-DDDD-000000000001', DeviceId: 'd1', LastActivityDate: '2026-11-23T20:00:00Z', NowPlayingItem: { Id: 'e1'.padEnd(32, '0'), Type: 'Episode', Name: 'Épisode' }, PlayState: { PositionTicks: 5, IsPaused: true, PlayMethod: 'DirectPlay' } }],
      }),
    );
    await waitFor(() => batches.length === 1);
    expect(batches[0]?.[0]).toMatchObject({ id: 's1', userId: 'aaaaaaaabbbbccccdddd000000000001', playState: { isPaused: true, positionTicks: 5 } });
  });

  it('rejette une clé refusée par Jellyfin', async () => {
    const server = await startServer({ acceptKey: 'autre-cle-0123456789' });
    cleanups.push(() => server.close());
    const socket = new JellyfinSessionSocket({ url: server.url, apiKey: API_KEY }, identity, { onSessions: () => undefined, onClose: () => undefined }, logger);
    await expect(socket.connect()).rejects.toThrow(/HTTP 401/);
  });

  it('signale une coupure côté serveur, mais pas une fermeture demandée par le client', async () => {
    const server = await startServer();
    cleanups.push(() => server.close());
    const closes: string[] = [];
    const socket = new JellyfinSessionSocket({ url: server.url, apiKey: API_KEY }, identity, { onSessions: () => undefined, onClose: (r) => closes.push(r) }, logger);
    await socket.connect();
    server.clients[0]?.terminate();
    await waitFor(() => closes.length === 1);

    const second = new JellyfinSessionSocket({ url: server.url, apiKey: API_KEY }, identity, { onSessions: () => undefined, onClose: (r) => closes.push(r) }, logger);
    await second.connect();
    second.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(closes).toHaveLength(1);
  });

  it('rejette un serveur injoignable', async () => {
    const socket = new JellyfinSessionSocket({ url: 'http://127.0.0.1:9/jellyfin', apiKey: API_KEY }, identity, { onSessions: () => undefined, onClose: () => undefined }, logger);
    await expect(socket.connect()).rejects.toThrow();
  });
});
