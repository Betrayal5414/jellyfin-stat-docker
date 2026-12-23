import type { Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies } from '../../../src/container.js';
import { RealtimeService } from '../../../src/ingestion/realtime-service.js';
import { DemoClient } from '../../../src/integrations/demo/demo-client.js';
import type { SessionSocketHandlers } from '../../../src/integrations/jellyfin/session-socket.js';
import type { MediaServerSession } from '../../../src/integrations/media-server.js';
import { createLogger } from '../../../src/lib/logger.js';
import { CatalogStubRepository } from '../../../src/repositories/catalog-stub.repository.js';
import { PlaybackEventRepository } from '../../../src/repositories/playback-event.repository.js';
import { PlaybackSessionRepository } from '../../../src/repositories/playback-session.repository.js';
import { EventStore } from '../../../src/services/events/event-store.js';
import { SessionBuilder } from '../../../src/services/sessions/session-builder.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Reconstruction des sessions de bout en bout, sur MariaDB : états de sessions → moteur de
 * différences → événements bruts → sessions. Heures contrôlées pour des durées exactes.
 */
const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const T0 = Date.UTC(2026, 10, 23, 20, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const ticks = (seconds: number) => seconds * 10_000_000;

const USER = '29cf89a8fa7e4b2593d49a93b8d14e22';
const MOVIE = 'aa'.padEnd(32, '0');
const SERIES = 'c462c1561017391fd5ba1bbac9c6bda1';
const SEASON = '75358199f376c4152bf67294fd26032b';
const EP1 = '711eb6f8f68083b168f7be321fbc1718';
const EP2 = '711eb6f8f68083b168f7be321fbc1719';

type ItemSpec = { id: string; type: 'Movie' | 'Episode'; name: string; episode?: number };
const MOVIE_ITEM: ItemSpec = { id: MOVIE, type: 'Movie', name: 'Le Phare du Nord' };
const episode = (id: string, n: number): ItemSpec => ({ id, type: 'Episode', name: `Épisode ${n}`, episode: n });

function playing(
  item: ItemSpec,
  positionSeconds: number,
  options: { id?: string; isPaused?: boolean; device?: string; playMethod?: string; transcoding?: unknown } = {},
): MediaServerSession {
  const isEpisode = item.type === 'Episode';
  return {
    id: options.id ?? 'jf-session-1',
    userId: USER,
    userName: 'Alice',
    client: 'Jellyfin Web',
    deviceId: options.device ?? 'appareil-salon',
    deviceName: 'Salon',
    applicationVersion: '10.11.0',
    remoteEndPoint: '192.0.2.1',
    lastActivityAt: null,
    lastPausedAt: null,
    nowPlaying: {
      itemId: item.id,
      itemType: item.type,
      name: item.name,
      seriesId: isEpisode ? SERIES : null,
      seasonId: isEpisode ? SEASON : null,
      seriesName: isEpisode ? 'Station Orion' : null,
      seasonName: isEpisode ? 'Saison 1' : null,
      indexNumber: item.episode ?? null,
      parentIndexNumber: isEpisode ? 1 : null,
      productionYear: 2024,
      runtimeTicks: ticks(isEpisode ? 1500 : 6000),
    },
    playState: { positionTicks: ticks(positionSeconds), isPaused: options.isPaused ?? false, playMethod: options.playMethod ?? 'DirectPlay' },
    transcoding: options.transcoding ?? null,
    raw: { Id: options.id ?? 'jf-session-1', position: positionSeconds },
  };
}

/** Suivi en temps réel complet, avec un WebSocket simulé et une horloge contrôlée. */
class Harness {
  clock = at(0);
  handlers: SessionSocketHandlers | null = null;
  /** Réponse de Jellyfin quand l'état des sessions lui est redemandé ; `null` : injoignable. */
  httpSessions: MediaServerSession[] | null = null;
  readonly sessions = new PlaybackSessionRepository(db);
  readonly builder = new SessionBuilder({ sessions: this.sessions, catalog: new CatalogStubRepository(db), logger, now: () => this.clock });
  readonly realtime = new RealtimeService({
    dataSource: 'jellyfin',
    getConnection: async () => ({ url: 'http://jf.test', apiKey: 'cle-api-valide-0123456789abcdef' }),
    createClient: () => ({
      getServerInfo: async () => ({ serverId: 's', serverName: 'n', version: '12.4.0', productName: null }),
      getUsers: async () => [],
      getLibraries: async () => [],
      getItems: async () => ({ items: [], totalRecordCount: 0, startIndex: 0 }),
    getActivityLog: async () => ({ entries: [], totalRecordCount: 0 }),
    getUserItemData: async () => null,
      getSessions: async () => {
        if (!this.httpSessions) throw new Error('Jellyfin injoignable');
        return this.httpSessions;
      },
      getImage: async () => null,
    }),
    createDemoClient: () => new DemoClient(),
    createSocket: (_connection, handlers) => ({
      connect: async () => void (this.handlers = handlers),
      close: () => undefined,
    }),
    eventStore: new EventStore(new PlaybackEventRepository(db), logger),
    sessionBuilder: this.builder,
    logger,
    now: () => this.clock,
    options: { lossCheckMs: 3_600_000, lostAfterMs: 5 * 60_000 },
  });

  async start(): Promise<void> {
    await this.builder.initialize();
    this.realtime.start();
    for (let i = 0; i < 200 && !this.handlers; i += 1) await new Promise((r) => setTimeout(r, 5));
  }

  /** Envoie un état des sessions observé à `seconds` et attend son traitement complet. */
  async push(seconds: number, sessions: MediaServerSession[]): Promise<void> {
    this.clock = at(seconds);
    this.handlers?.onSessions(sessions, at(seconds));
    await this.realtime.whenIdle();
  }
}

const harnesses: Harness[] = [];
async function harness(): Promise<Harness> {
  const h = new Harness();
  harnesses.push(h);
  await h.start();
  return h;
}

async function allSessions() {
  return db.selectFrom('playback_sessions').selectAll().orderBy('id').execute();
}

beforeEach(() => truncate(db, ['playback_events', 'playback_sessions', 'media_items', 'users', 'devices', 'libraries', 'auth_sessions']));
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.realtime.stop();
});
afterAll(() => db.destroy());

describe('reconstruction des sessions', () => {
  it('reconstitue une lecture complète : temps joué, pauses, positions, événements rattachés', async () => {
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    await h.push(60, [playing(MOVIE_ITEM, 60, { isPaused: true })]);
    await h.push(120, [playing(MOVIE_ITEM, 60)]);
    await h.push(180, []);

    const [session] = await allSessions();
    expect(session).toMatchObject({
      state: 'ended',
      end_reason: 'stopped',
      source: 'websocket',
      user_id: USER,
      item_id: MOVIE,
      device_id: 'appareil-salon',
      client: 'Jellyfin Web',
      play_duration_ms: 120_000,
      pause_duration_ms: 60_000,
      start_position_ticks: 0,
      end_position_ticks: ticks(60),
      runtime_ticks: ticks(6000),
      has_gap: 0,
    });
    expect(session?.started_at).toEqual(at(0));
    expect(session?.ended_at).toEqual(at(180));

    const events = await db.selectFrom('playback_events').select(['type', 'session_id']).orderBy('id').execute();
    expect(events.map((e) => e.type)).toEqual(['start', 'pause', 'resume', 'stop']);
    expect(events.every((e) => e.session_id === session?.id)).toBe(true);
  });

  it('conserve une lecture de 3 secondes comme une session à part entière', async () => {
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    await h.push(3, []);
    const [session] = await allSessions();
    expect(session).toMatchObject({ state: 'ended', play_duration_ms: 3000 });
  });

  it("crée les fiches minimales du catalogue (utilisateur, appareil, épisode, série, saison)", async () => {
    const h = await harness();
    await h.push(0, [playing(episode(EP1, 1), 0)]);

    expect(await db.selectFrom('users').select(['id', 'name']).execute()).toEqual([{ id: USER, name: 'Alice' }]);
    expect(await db.selectFrom('devices').select(['id', 'name', 'client']).execute()).toEqual([
      { id: 'appareil-salon', name: 'Salon', client: 'Jellyfin Web' },
    ]);
    // Tri en JavaScript : MariaDB trie une colonne ENUM selon l'ordre de déclaration, pas alphabétiquement.
    const items = (await db.selectFrom('media_items').select(['id', 'type', 'name', 'series_id', 'season_id', 'is_placeholder']).execute()).sort((a, b) => a.type.localeCompare(b.type));
    expect(items).toEqual([
      { id: EP1, type: 'Episode', name: 'Épisode 1', series_id: SERIES, season_id: SEASON, is_placeholder: 1 },
      { id: SEASON, type: 'Season', name: 'Saison 1', series_id: SERIES, season_id: null, is_placeholder: 1 },
      { id: SERIES, type: 'Series', name: 'Station Orion', series_id: null, season_id: null, is_placeholder: 1 },
    ]);
    const [session] = await allSessions();
    expect(session).toMatchObject({ series_id: SERIES, season_id: SEASON, state: 'active' });
  });

  it("n'écrase jamais une fiche du catalogue déjà connue et reprend sa bibliothèque", async () => {
    const now = at(0);
    await db.insertInto('libraries').values({ id: 'b'.repeat(32), name: 'Films', collection_type: 'movies', first_seen_at: now, last_synced_at: now }).execute();
    await db
      .insertInto('media_items')
      .values({ id: MOVIE, type: 'Movie', name: 'Titre synchronisé', library_id: 'b'.repeat(32), is_placeholder: 0, first_seen_at: now, last_synced_at: now })
      .execute();
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 0)]);

    const item = await db.selectFrom('media_items').select(['name', 'is_placeholder']).where('id', '=', MOVIE).executeTakeFirstOrThrow();
    expect(item).toEqual({ name: 'Titre synchronisé', is_placeholder: 0 });
    expect((await allSessions())[0]?.library_id).toBe('b'.repeat(32));
  });

  it("sépare l'épisode suivant dans une nouvelle session", async () => {
    const h = await harness();
    await h.push(0, [playing(episode(EP1, 1), 0)]);
    await h.push(1500, [playing(episode(EP2, 2), 0)]);
    await h.push(1600, []);
    const sessions = await allSessions();
    expect(sessions.map((s) => [s.item_id, s.state, s.end_reason, s.play_duration_ms])).toEqual([
      [EP1, 'ended', 'item_changed', 1_500_000],
      [EP2, 'ended', 'stopped', 100_000],
    ]);
  });

  it('suit indépendamment deux lectures simultanées', async () => {
    const h = await harness();
    const second = (s: number) => playing(episode(EP1, 1), s, { id: 'jf-session-2', device: 'appareil-chambre' });
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    await h.push(10, [playing(MOVIE_ITEM, 10), second(0)]);
    await h.push(40, [second(30)]);
    await h.push(50, []);
    const sessions = await allSessions();
    expect(sessions.map((s) => [s.jellyfin_session_id, s.play_duration_ms])).toEqual([
      ['jf-session-1', 40_000],
      ['jf-session-2', 40_000],
    ]);
  });

  it("n'ajoute rien quand le même état est reçu deux fois", async () => {
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    expect(await allSessions()).toHaveLength(1);
    expect(await db.selectFrom('playback_events').selectAll().execute()).toHaveLength(1);
  });
});

describe('redémarrage du backend pendant une lecture', () => {
  async function crashDuringPlayback(): Promise<void> {
    const first = await harness();
    await first.push(0, [playing(MOVIE_ITEM, 0)]);
    await first.push(60, [playing(MOVIE_ITEM, 60)]);
    await first.realtime.stop(); // arrêt brutal : aucun « stop » enregistré
    expect((await allSessions())[0]?.state).toBe('active');
  }

  it('reprend la même session et compte la période non observée si la position a avancé d autant', async () => {
    await crashDuringPlayback();
    const second = await harness();
    await second.push(120, [playing(MOVIE_ITEM, 119)]);
    await second.push(150, []);

    const sessions = await allSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ state: 'ended', end_reason: 'stopped', has_gap: 0, play_duration_ms: 150_000 });
  });

  it("marque un trou sans compter la période si la position ne correspond pas", async () => {
    await crashDuringPlayback();
    const second = await harness();
    await second.push(600, [playing(MOVIE_ITEM, 70)]);
    await second.push(610, []);
    const [session] = await allSessions();
    // 60 s observées avant l'arrêt (progression à 60 s) + 10 s après la reprise ; les 540 s du trou ne comptent pas.
    expect(session).toMatchObject({ has_gap: 1, play_duration_ms: 70_000 });
  });

  it("clôt la session restée ouverte si la lecture n'existe plus au premier état reçu", async () => {
    await crashDuringPlayback();
    const second = await harness();
    await second.push(300, []);
    const [session] = await allSessions();
    expect(session).toMatchObject({ state: 'ended', end_reason: 'backend_restart' });
    expect(session?.ended_at).toEqual(at(60)); // dernier événement connu avant l'arrêt (la progression à 60 s)
  });
});

describe('silence prolongé de Jellyfin', () => {
  it("Jellyfin injoignable : clôt les sessions ouvertes comme interrompues, puis ouvre une nouvelle session au retour", async () => {
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    await h.push(30, [playing(MOVIE_ITEM, 30)]);

    h.clock = at(30 + 4 * 60);
    await h.realtime.checkConnectionLoss();
    expect((await allSessions())[0]?.state).toBe('active'); // moins de 5 minutes : rien

    h.clock = at(30 + 6 * 60);
    await h.realtime.checkConnectionLoss();
    const [interrupted] = await allSessions();
    expect(interrupted).toMatchObject({ state: 'interrupted', end_reason: 'session_lost' });
    expect(interrupted?.ended_at).toEqual(at(30));

    await h.push(500, [playing(MOVIE_ITEM, 400)]);
    const sessions = await allSessions();
    expect(sessions.map((s) => s.state)).toEqual(['interrupted', 'active']);
  });

  it("Jellyfin répond sans la lecture : la clôt comme arrêtée, datée du dernier état reçu", async () => {
    // Cas réel (Wholphin, 19/12/2026) : pause à la fin du film, arrêt jamais montré par le WebSocket.
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 5970)]);
    await h.push(30, [playing(MOVIE_ITEM, 6000, { isPaused: true })]);

    h.httpSessions = [];
    h.clock = at(30 + 6 * 60);
    await h.realtime.checkConnectionLoss();
    const [session] = await allSessions();
    expect(session).toMatchObject({ state: 'ended', end_reason: 'stopped', play_duration_ms: 30_000 });
    expect(session?.ended_at).toEqual(at(30));
    const stop = await db.selectFrom('playback_events').selectAll().where('type', '=', 'stop').executeTakeFirst();
    expect(stop).toMatchObject({ source: 'polling', session_id: session?.id });
    expect(stop?.received_at).toEqual(at(30 + 6 * 60));
  });

  it('Jellyfin montre encore la lecture : elle reste ouverte jusqu’à sa disparition', async () => {
    const h = await harness();
    await h.push(0, [playing(MOVIE_ITEM, 0)]);
    await h.push(30, [playing(MOVIE_ITEM, 30, { isPaused: true })]);

    h.httpSessions = [playing(MOVIE_ITEM, 30, { isPaused: true })];
    h.clock = at(30 + 6 * 60);
    await h.realtime.checkConnectionLoss();
    expect((await allSessions())[0]).toMatchObject({ state: 'paused', ended_at: null });

    h.clock = at(30 + 8 * 60);
    await h.realtime.checkConnectionLoss();
    expect((await allSessions())[0]?.state).toBe('paused'); // la vérification compte comme un état reçu

    h.httpSessions = [];
    h.clock = at(30 + 12 * 60);
    await h.realtime.checkConnectionLoss();
    const [session] = await allSessions();
    expect(session).toMatchObject({ state: 'ended', end_reason: 'stopped' });
    expect(session?.ended_at).toEqual(at(30 + 6 * 60));
  });
});

describe('API historique', () => {
  const PASSWORD = 'secours-tres-long-123';
  let app: Express;
  let cookie: string;

  beforeAll(async () => {
    const config = loadTestConfig();
    app = createApp(buildDependencies(config, logger, db));
  });

  beforeEach(async () => {
    await ensureTestAccount(db, 'secours', PASSWORD);
    const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password: PASSWORD });
    cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
  });

  it('liste les sessions (même très courtes) et donne le détail avec les événements dans l ordre', async () => {
    const h = await harness();
    await h.push(0, [playing(episode(EP1, 1), 0)]);
    await h.push(2, []);
    await h.push(10, [playing(MOVIE_ITEM, 0)]);

    expect((await request(app).get('/api/v1/history')).status).toBe(401);
    const list = await request(app).get('/api/v1/history').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body.items.map((s: { item: { name: string }; state: string }) => [s.item.name, s.state])).toEqual([
      ['Le Phare du Nord', 'active'],
      ['Épisode 1', 'ended'],
    ]);
    const short = list.body.items[1];
    expect(short).toMatchObject({ user: { id: USER, name: 'Alice' }, series: { id: SERIES, name: 'Station Orion' }, playDurationMs: 2000, device: { name: 'Salon' } });

    const detail = await request(app).get(`/api/v1/history/${short.id}`).set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.events.map((e: { type: string }) => e.type)).toEqual(['start', 'stop']);

    // Événement enregistré après coup (rattrapage par le journal d'activité) mais daté d'avant le
    // démarrage : il se range à son heure, pas à la fin.
    const start = new Date(detail.body.events[0].occurredAt);
    await db
      .insertInto('playback_events')
      .values({
        event_uid: 'activity:ordre-chronologique',
        session_id: short.id,
        type: 'start',
        source: 'activity_log',
        occurred_at: new Date(start.getTime() - 1000),
        received_at: new Date(start.getTime() + 3_600_000),
      })
      .execute();
    const reordered = await request(app).get(`/api/v1/history/${short.id}`).set('Cookie', cookie);
    expect(reordered.body.events.map((e: { source: string; type: string }) => `${e.source}:${e.type}`)).toEqual([
      'activity_log:start',
      `${detail.body.events[0].source}:start`,
      `${detail.body.events[1].source}:stop`,
    ]);

    const filtered = await request(app).get('/api/v1/history?state=active').set('Cookie', cookie);
    expect(filtered.body.items).toHaveLength(1);
  });

  it('donne le détail du transcodage d une lecture convertie, pas celui d une lecture directe', async () => {
    const h = await harness();
    const transcoding = {
      VideoCodec: 'hevc', AudioCodec: 'aac', Container: 'mp4', IsVideoDirect: true, IsAudioDirect: false, Bitrate: 8_205_540,
      Width: 1920, Height: 1080, AudioChannels: 6, HardwareAccelerationType: 'none', TranscodeReasons: ['AudioCodecNotSupported'],
    };
    await h.push(0, [playing(MOVIE_ITEM, 0, { playMethod: 'Transcode', transcoding })]);
    await h.push(10, []);
    await h.push(20, [playing(episode(EP1, 1), 0)]);

    const list = await request(app).get('/api/v1/history').set('Cookie', cookie);
    const byName = (name: string) => list.body.items.find((s: { item: { name: string } }) => s.item.name === name);
    expect(byName('Le Phare du Nord').transcoding).toEqual({
      videoCodec: 'hevc', audioCodec: 'aac', container: 'mp4', bitrate: 8_205_540, width: 1920, height: 1080, audioChannels: 6,
      isVideoDirect: true, isAudioDirect: false, hardwareAcceleration: 'none', reasons: ['AudioCodecNotSupported'],
    });
    expect(byName('Épisode 1').transcoding).toBeNull();
    const watches = await request(app).get('/api/v1/history/watches').set('Cookie', cookie);
    const watch = watches.body.items.find((w: { sessions: { item: { name: string } }[] }) => w.sessions[0]?.item.name === 'Le Phare du Nord');
    expect(watch.sessions[0].transcoding.reasons).toEqual(['AudioCodecNotSupported']);
  });

  it('répond 404 pour une session inconnue et 400 pour un identifiant invalide', async () => {
    expect((await request(app).get('/api/v1/history/999999').set('Cookie', cookie)).status).toBe(404);
    expect((await request(app).get('/api/v1/history/abc').set('Cookie', cookie)).body.error.code).toBe('VALIDATION_ERROR');
  });
});
