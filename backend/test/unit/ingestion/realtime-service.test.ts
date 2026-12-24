import { JellyfinApiError } from '../../../src/integrations/jellyfin/http-client.js';
import { afterEach, describe, expect, it } from 'vitest';
import { RealtimeService, reconnectDelay, type RealtimeDependencies } from '../../../src/ingestion/realtime-service.js';
import { DemoClient } from '../../../src/integrations/demo/demo-client.js';
import type { SessionSocketHandlers } from '../../../src/integrations/jellyfin/session-socket.js';
import type { MediaServerClient, MediaServerSession } from '../../../src/integrations/media-server.js';
import { createLogger } from '../../../src/lib/logger.js';
import type { RawPlaybackEventInput } from '../../../src/services/events/raw-event.js';
import { JellyfinConnectionError } from '../../../src/services/settings/jellyfin-connection.js';

const logger = createLogger({ level: 'silent', appEnv: 'test' });
const CONNECTION = { url: 'http://jf.test/jellyfin', apiKey: 'cle-api-valide-0123456789abcdef' };
const FAST = {
  pollActiveMs: 20,
  pollIdleMs: 20,
  progressIntervalMs: 30_000,
  reconnectBaseMs: 5,
  reconnectMaxMs: 20,
  maxWebsocketFailures: 3,
  websocketRetryMs: 120,
  notConfiguredRetryMs: 30,
};

function playing(id: string, isPaused = false): MediaServerSession {
  return {
    id, userId: 'u'.padEnd(32, '0'), userName: 'U', client: 'Web', deviceId: `appareil-${id}`, deviceName: null,
    applicationVersion: null, remoteEndPoint: null, lastActivityAt: null, lastPausedAt: null,
    nowPlaying: { itemId: 'e1'.padEnd(32, '0'), itemType: 'Episode', name: 'É', seriesId: null, seasonId: null, seriesName: null, seasonName: null, indexNumber: null, parentIndexNumber: null, productionYear: null, runtimeTicks: 1 },
    playState: { positionTicks: 0, isPaused, playMethod: 'DirectPlay' }, transcoding: null, raw: { id },
  };
}

/** Client Jellyfin simulé : version et sessions modifiables. */
function fakeClient(version: string, sessions: () => MediaServerSession[]): MediaServerClient & { sessionCalls: number } {
  const client = {
    sessionCalls: 0,
    getServerInfo: async () => ({ serverId: 's', serverName: 'n', version, productName: null }),
    getUsers: async () => [],
    getLibraries: async () => [],
    getItems: async () => ({ items: [], totalRecordCount: 0, startIndex: 0 }),
    getActivityLog: async () => ({ entries: [], totalRecordCount: 0 }),
    getUserItemData: async () => null,
    getImage: async () => null,
    getSessions: async () => {
      client.sessionCalls += 1;
      return sessions();
    },
  };
  return client;
}

/** WebSocket simulé : échecs de connexion programmables, envoi d'états, coupure. */
class FakeSockets {
  failuresLeft = 0;
  attempts = 0;
  handlers: SessionSocketHandlers | null = null;
  create = (_connection: unknown, handlers: SessionSocketHandlers) => {
    const owner = this;
    return {
      async connect() {
        owner.attempts += 1;
        if (owner.failuresLeft > 0) {
          owner.failuresLeft -= 1;
          throw new Error('connexion refusée');
        }
        owner.handlers = handlers;
      },
      close() {
        if (owner.handlers === handlers) owner.handlers = null;
      },
    };
  };
  push(sessions: MediaServerSession[]) {
    this.handlers?.onSessions(sessions, new Date());
  }
  drop() {
    const handlers = this.handlers;
    this.handlers = null;
    handlers?.onClose('fermée (code 1006)');
  }
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition non atteinte');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const services: RealtimeService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stop();
});

function build(overrides: Partial<RealtimeDependencies>) {
  const recorded: RawPlaybackEventInput[] = [];
  const sockets = new FakeSockets();
  const service = new RealtimeService({
    dataSource: 'jellyfin',
    getConnection: async () => CONNECTION,
    createClient: () => fakeClient('12.4.0', () => []),
    createDemoClient: () => new DemoClient(),
    createSocket: sockets.create,
    eventStore: { record: async (event) => (recorded.push(event), { status: 'inserted', id: recorded.length }) },
    logger,
    options: FAST,
    ...overrides,
  });
  services.push(service);
  return { service, recorded, sockets };
}

describe('reconnectDelay', () => {
  it('double à chaque échec, plafonne et ajoute ±20 %', () => {
    expect(reconnectDelay(1, 1000, 60_000, () => 0.5)).toBe(1000);
    expect(reconnectDelay(3, 1000, 60_000, () => 0.5)).toBe(4000);
    expect(reconnectDelay(20, 1000, 60_000, () => 0.5)).toBe(60_000);
    expect(reconnectDelay(1, 1000, 60_000, () => 0)).toBe(800);
    expect(reconnectDelay(1, 1000, 60_000, () => 1)).toBe(1200);
  });
});

describe('RealtimeService', () => {
  it('utilise le WebSocket avec Jellyfin récent et enregistre les événements déduits', async () => {
    const { service, recorded, sockets } = build({});
    service.start();
    await waitFor(() => service.getStatus().mode === 'websocket');
    expect(service.getStatus()).toMatchObject({ connected: true, websocketFailures: 0 });

    sockets.push([playing('a')]);
    sockets.push([playing('a', true)]);
    sockets.push([]);
    await waitFor(() => recorded.length === 3);
    expect(recorded.map((e) => [e.type, e.source])).toEqual([
      ['start', 'websocket'],
      ['pause', 'websocket'],
      ['stop', 'websocket'],
    ]);
  });

  it('se reconnecte après une coupure', async () => {
    const { service, sockets } = build({});
    service.start();
    await waitFor(() => service.getStatus().mode === 'websocket');
    sockets.drop();
    await waitFor(() => sockets.attempts === 2 && sockets.handlers !== null);
    expect(service.getStatus()).toMatchObject({ mode: 'websocket', connected: true, websocketFailures: 0 });
  });

  it('bascule sur le polling après 3 échecs WebSocket, puis revient au WebSocket', async () => {
    let current = [playing('a')];
    const client = fakeClient('12.4.0', () => current);
    const { service, recorded, sockets } = build({ createClient: () => client });
    sockets.failuresLeft = 3;
    service.start();

    await waitFor(() => service.getStatus().mode === 'polling');
    expect(service.getStatus().websocketFailures).toBe(3);
    await waitFor(() => recorded.length === 1);
    expect(recorded[0]).toMatchObject({ type: 'start', source: 'polling' });

    // Retour au WebSocket : l'état suivi est conservé, aucun faux « démarrage ».
    await waitFor(() => service.getStatus().mode === 'websocket', 3000);
    const callsAtSwitch = client.sessionCalls;
    sockets.push([playing('a')]);
    current = [];
    sockets.push([]);
    await waitFor(() => recorded.length === 2);
    expect(recorded.map((e) => [e.type, e.source])).toEqual([
      ['start', 'polling'],
      ['stop', 'websocket'],
    ]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(client.sessionCalls).toBe(callsAtSwitch); // le polling est arrêté
  });

  it('utilise directement le polling avec un Jellyfin sans abonnement WebSocket (10.10)', async () => {
    const { service, sockets } = build({ createClient: () => fakeClient('10.10.7', () => []) });
    service.start();
    await waitFor(() => service.getStatus().mode === 'polling');
    expect(sockets.attempts).toBe(0);
  });

  it('garde la clé de la dernière erreur de Jellyfin, traduite par l’interface', async () => {
    const client = fakeClient('10.10.7', () => []);
    client.getSessions = async () => {
      throw new JellyfinApiError('unavailable', 'jellyfin.unreachable');
    };
    const { service } = build({ createClient: () => client });
    service.start();
    await waitFor(() => service.getStatus().lastErrorKey === 'jellyfin.unreachable');
    expect(service.getStatus().lastError).toBe('Jellyfin is unreachable.');
  });

  it('reste inactif tant que Jellyfin n est pas configuré, puis démarre dès qu il l est', async () => {
    let configured = false;
    const { service } = build({
      getConnection: async () => {
        if (!configured) throw new JellyfinConnectionError('JELLYFIN_NOT_CONFIGURED', 'jellyfin.notConfigured');
        return CONNECTION;
      },
    });
    service.start();
    await waitFor(() => service.getStatus().detailKey === 'jellyfin.notConfigured');
    expect(service.getStatus().detail).toBe('The Jellyfin server is not configured.');
    expect(service.getStatus()).toMatchObject({ mode: 'idle', connected: false });
    configured = true;
    await waitFor(() => service.getStatus().mode === 'websocket');
  });

  it('interroge le simulateur en mode démonstration', async () => {
    const start = Date.UTC(2026, 10, 23, 20, 0);
    const { service, recorded } = build({ dataSource: 'demo', createDemoClient: () => new DemoClient(() => new Date(start)), now: () => new Date(start) });
    service.start();
    await waitFor(() => service.getStatus().mode === 'polling');
    expect(service.getStatus()).toMatchObject({ detail: 'demo mode', detailKey: 'realtime.demo' });
    await waitFor(() => service.getStatus().lastSnapshotAt !== null);
    expect(recorded.every((e) => e.source === 'demo')).toBe(true);
  });

  it("s'arrête complètement", async () => {
    const client = fakeClient('10.10.7', () => []);
    const { service } = build({ createClient: () => client });
    service.start();
    await waitFor(() => client.sessionCalls >= 2);
    await service.stop();
    const calls = client.sessionCalls;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(client.sessionCalls).toBe(calls);
    expect(service.getStatus().mode).toBe('idle');
  });
});
