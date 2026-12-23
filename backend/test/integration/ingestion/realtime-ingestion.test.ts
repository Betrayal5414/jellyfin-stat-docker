import type { Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { SettingsRepository } from '../../../src/repositories/settings.repository.js';
import { JellyfinConnectionService } from '../../../src/services/settings/jellyfin-connection.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { FAKE_JELLYFIN_API_KEY, FakeJellyfin } from '../support/fake-jellyfin.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Bout en bout : faux Jellyfin (REST + WebSocket) → suivi en temps réel → moteur de différences
 * → EventStore → MariaDB. Scénarios rejoués à l'identique de ce qu'envoie Jellyfin.
 */
const jellyfin = new FakeJellyfin([]);
const db = createTestDatabase();
const PASSWORD = 'secours-tres-long-123';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };
const EPISODE = '711eb6f8f68083b168f7be321fbc1718';

let deps: AppDependencies;
let app: Express;

/** Session au format Jellyfin (SessionInfoDto). */
function jellyfinSession(positionSeconds: number, isPaused = false) {
  return {
    Id: 'f3c0b2a1d4e5f60718293a4b5c6d7e8f',
    UserId: '29cf89a8fa7e4b2593d49a93b8d14e22',
    UserName: 'Utilisateur',
    Client: 'Jellyfin Android TV',
    DeviceId: 'appareil-salon',
    DeviceName: 'Salon',
    ApplicationVersion: '0.19.7',
    LastActivityDate: '2026-11-23T20:00:00.000Z',
    NowPlayingItem: { Id: EPISODE, Name: 'Épisode', Type: 'Episode', RunTimeTicks: 36_000_000_000 },
    PlayState: { PositionTicks: positionSeconds * 10_000_000, IsPaused: isPaused, PlayMethod: 'DirectPlay' },
  };
}
const backendOwnSession = { Id: 'backend', UserId: '00000000000000000000000000000000', DeviceId: 'jellyfin-stat-backend', LastActivityDate: '2026-11-23T20:00:00.000Z' };

async function waitFor(condition: () => Promise<boolean> | boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > timeoutMs) {
      // État du suivi au moment de l'échec : sans lui, un échec ponctuel (machine chargée) reste inexplicable.
      const { mode, connected, websocketFailures, lastError, detail } = deps.realtime.getStatus();
      throw new Error(
        `condition non atteinte en ${timeoutMs} ms ; suivi : ${JSON.stringify({ mode, connected, websocketFailures, lastError, detail })} ; ` +
          `connexions WebSocket vues par le faux Jellyfin : ${jellyfin.websocketClients}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function storedTypes(): Promise<[string, string][]> {
  const rows = await db.selectFrom('playback_events').select(['type', 'source']).orderBy('id').execute();
  return rows.map((r) => [r.type, r.source]);
}

beforeAll(async () => {
  await jellyfin.start();
});

beforeEach(async () => {
  await truncate(db, ['playback_events', 'auth_sessions', 'app_settings']);
  jellyfin.reset();
  const config = loadTestConfig({ DATA_SOURCE: 'jellyfin' });
  await new JellyfinConnectionService(new SettingsRepository(db), config.security.secretKey).save({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY });
  deps = buildDependencies(config, createLogger({ level: 'silent', appEnv: 'test' }), db, {
    jellyfinHttpOptions: { retries: 0, timeoutMs: 2000 },
    realtimeOptions: { pollActiveMs: 50, pollIdleMs: 50, reconnectBaseMs: 20, reconnectMaxMs: 50, maxWebsocketFailures: 3, websocketRetryMs: 300 },
  });
  app = createApp(deps);
});

afterEach(() => deps.realtime.stop());
afterAll(async () => {
  await jellyfin.stop();
  await db.destroy();
});

describe('suivi en temps réel de bout en bout', () => {
  it('enregistre une lecture complète reçue par WebSocket, en ignorant la session du backend', async () => {
    deps.realtime.start();
    await waitFor(() => deps.realtime.getStatus().mode === 'websocket');

    const steps = [
      [jellyfinSession(0), backendOwnSession],
      [jellyfinSession(5, true), backendOwnSession],
      [jellyfinSession(5, false), backendOwnSession],
      [backendOwnSession],
    ];
    for (const [index, sessions] of steps.entries()) {
      jellyfin.sessions = sessions;
      jellyfin.pushSessions();
      await waitFor(async () => (await storedTypes()).length === index + 1);
    }
    expect(await storedTypes()).toEqual([
      ['start', 'websocket'],
      ['pause', 'websocket'],
      ['resume', 'websocket'],
      ['stop', 'websocket'],
    ]);
    const stop = await db.selectFrom('playback_events').selectAll().where('type', '=', 'stop').executeTakeFirstOrThrow();
    expect(stop).toMatchObject({ item_id: EPISODE, device_id: 'appareil-salon', position_ticks: 50_000_000 });
  });

  it('bascule sur le polling quand le WebSocket est refusé, sans perdre ni dupliquer d événement', async () => {
    jellyfin.websocketEnabled = false;
    jellyfin.sessions = [jellyfinSession(0)];
    deps.realtime.start();

    await waitFor(() => deps.realtime.getStatus().mode === 'polling');
    await waitFor(async () => (await storedTypes()).length === 1);
    expect(await storedTypes()).toEqual([['start', 'polling']]);

    // Le WebSocket redevient disponible : retour au WebSocket, sans nouveau « démarrage ».
    jellyfin.websocketEnabled = true;
    await waitFor(() => deps.realtime.getStatus().mode === 'websocket');
    jellyfin.sessions = [];
    jellyfin.pushSessions();
    await waitFor(async () => (await storedTypes()).length === 2);
    expect(await storedTypes()).toEqual([
      ['start', 'polling'],
      ['stop', 'websocket'],
    ]);
  });

  it('se reconnecte après une coupure du WebSocket', async () => {
    deps.realtime.start();
    await waitFor(() => jellyfin.websocketClients === 1);
    jellyfin.dropWebsockets();
    // La coupure laisse une trace durable (dernière erreur). L'état intermédiaire (1 échec, 0 connexion) peut
    // durer moins que l'intervalle de vérification : sur une machine rapide, la reconnexion est déjà faite.
    await waitFor(() => deps.realtime.getStatus().lastError?.includes('WebSocket fermée') === true);
    await waitFor(() => jellyfin.websocketClients === 1 && deps.realtime.getStatus().mode === 'websocket');

    jellyfin.sessions = [jellyfinSession(0)];
    jellyfin.pushSessions();
    await waitFor(async () => (await storedTypes()).length === 1);
  });

  it('montre une lecture en cours sur GET /live/sessions : apparition, pause, disparition en moins de 5 s', async () => {
    expect((await request(app).get('/api/v1/live/sessions')).status).toBe(401);
    await ensureTestAccount(db, 'secours', PASSWORD);
    const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
    const live = async () => (await request(app).get('/api/v1/live/sessions').set('Cookie', cookie)).body as { sessions: { state: string; positionTicks: number }[] };

    deps.realtime.start();
    await waitFor(() => deps.realtime.getStatus().mode === 'websocket');
    const steps: [unknown[], (body: Awaited<ReturnType<typeof live>>) => boolean][] = [
      [[jellyfinSession(10), backendOwnSession], (body) => body.sessions.length === 1 && body.sessions[0]?.state === 'playing'],
      [[jellyfinSession(15, true), backendOwnSession], (body) => body.sessions[0]?.state === 'paused' && body.sessions[0]?.positionTicks === 150_000_000],
      [[backendOwnSession], (body) => body.sessions.length === 0],
    ];
    for (const [sessions, visible] of steps) {
      const sentAt = Date.now();
      jellyfin.sessions = sessions;
      jellyfin.pushSessions();
      await waitFor(async () => visible(await live()), 5000);
      expect(Date.now() - sentAt).toBeLessThan(5000);
    }

    const response = await request(app).get('/api/v1/live/sessions').set('Cookie', cookie);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.realtime).toMatchObject({ mode: 'websocket', connected: true });
  });

  it('décrit la lecture en cours : média, utilisateur, appareil, méthode, temps joué', async () => {
    await ensureTestAccount(db, 'secours', PASSWORD);
    const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
    deps.realtime.start();
    await waitFor(() => deps.realtime.getStatus().mode === 'websocket');
    jellyfin.sessions = [jellyfinSession(10)];
    jellyfin.pushSessions();
    await waitFor(async () => (await storedTypes()).length === 1);
    await deps.realtime.whenIdle();

    const [session] = (await request(app).get('/api/v1/live/sessions').set('Cookie', cookie)).body.sessions;
    expect(session).toMatchObject({
      state: 'playing',
      user: { name: 'Utilisateur' },
      item: { id: EPISODE, name: 'Épisode', type: 'Episode', runtimeTicks: 36_000_000_000 },
      device: { name: 'Salon', client: 'Jellyfin Android TV', appVersion: '0.19.7' },
      positionTicks: 100_000_000,
      playMethod: 'DirectPlay',
      transcoding: null,
    });
    // La session enregistrée est retrouvée : début et temps joué sont connus.
    expect(typeof session.sessionId).toBe('number');
    expect(typeof session.startedAt).toBe('string');
    expect(session.playDurationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(session)).not.toContain('RemoteEndPoint');
  });

  it('expose son état sur GET /live/status (session requise)', async () => {
    deps.realtime.start();
    await waitFor(() => deps.realtime.getStatus().mode === 'websocket');
    jellyfin.sessions = [jellyfinSession(0)];
    jellyfin.pushSessions();
    await waitFor(async () => (await storedTypes()).length === 1);

    expect((await request(app).get('/api/v1/live/status')).status).toBe(401);
    await ensureTestAccount(db, 'secours', PASSWORD);
    const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
    const response = await request(app).get('/api/v1/live/status').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.realtime).toMatchObject({ mode: 'websocket', connected: true, activePlaybacks: 1, websocketFailures: 0 });
    expect(response.body.events).toMatchObject({ received: 1, inserted: 1, duplicates: 0, pending: 0 });
    expect(typeof response.body.realtime.lastSnapshotAt).toBe('string');
  });
});
