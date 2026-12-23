import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies } from '../../../src/container.js';
import { demoCatalog } from '../../../src/integrations/demo/demo-catalog.js';
import { DemoClient } from '../../../src/integrations/demo/demo-client.js';
import type { ActivityEntry, ItemsQuery, MediaServerClient, MediaServerItem, MediaServerLibrary, MediaServerUserItemData } from '../../../src/integrations/media-server.js';
import { createLogger } from '../../../src/lib/logger.js';
import { CatalogStubRepository } from '../../../src/repositories/catalog-stub.repository.js';
import { CatalogRepository } from '../../../src/repositories/catalog.repository.js';
import { PlaybackEventRepository } from '../../../src/repositories/playback-event.repository.js';
import { PlaybackSessionRepository } from '../../../src/repositories/playback-session.repository.js';
import { SyncRepository } from '../../../src/repositories/sync.repository.js';
import { EventStore } from '../../../src/services/events/event-store.js';
import { SessionBuilder } from '../../../src/services/sessions/session-builder.js';
import { ACTIVITY_CURSOR_KEY, ActivityReconciler } from '../../../src/services/sync/activity-reconcile.js';
import { CatalogSync } from '../../../src/services/sync/catalog-sync.js';
import { replayDemoHistory } from '../../../src/services/sync/demo-history.js';
import { JobScheduler } from '../../../src/services/sync/scheduler.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const catalog = new CatalogRepository(db);
const sync = new SyncRepository(db);
const T0 = new Date(Date.UTC(2026, 10, 23, 20, 0, 0));

const TABLES = [
  'playback_events', 'playback_sessions', 'media_files', 'media_items', 'devices', 'users', 'libraries',
  'sync_runs', 'sync_jobs', 'sync_state', 'auth_sessions', 'app_settings',
];
beforeEach(() => truncate(db, TABLES));
afterAll(() => db.destroy());

/** Source de données modifiable, bâtie sur le catalogue de démonstration. */
class FakeSource extends DemoClient implements MediaServerClient {
  removed = new Set<string>();
  extraLibraries: MediaServerLibrary[] = [];
  itemCalls: ItemsQuery[] = [];
  activity: ActivityEntry[] = [];
  overrideItems: ((query: ItemsQuery) => MediaServerItem[] | null) | null = null;

  override async getLibraries() {
    return [...(await super.getLibraries()), ...this.extraLibraries];
  }

  override async getItems(query: ItemsQuery) {
    this.itemCalls.push(query);
    const custom = this.overrideItems?.(query);
    if (custom) return { items: custom, totalRecordCount: custom.length, startIndex: 0 };
    const page = await super.getItems({ ...query, startIndex: 0, limit: 100_000 });
    const items = page.items.filter((item) => !this.removed.has(item.id));
    return { items: items.slice(query.startIndex, query.startIndex + query.limit), totalRecordCount: items.length, startIndex: query.startIndex };
  }

  override async getActivityLog() {
    return { entries: this.activity, totalRecordCount: this.activity.length };
  }

  /** État de lecture renvoyé pour tout média ; une `Error` est levée telle quelle. */
  userData: MediaServerUserItemData | Error | null = null;

  override async getUserItemData() {
    if (this.userData instanceof Error) throw this.userData;
    return this.userData;
  }
}

async function count(table: 'media_items' | 'media_files' | 'users' | 'libraries' | 'playback_sessions', where?: [string, unknown]) {
  let query = db.selectFrom(table).select((eb) => eb.fn.countAll<number>().as('n'));
  if (where) query = query.where(where[0] as never, '=', where[1] as never);
  return Number((await query.executeTakeFirstOrThrow()).n);
}

describe('synchronisation du catalogue', () => {
  const expected = () => {
    const all = [...demoCatalog().itemsByLibrary.values()].flat();
    const by = (type: string) => all.filter((item) => item.type === type).length;
    return { total: all.length, Series: by('Series'), Season: by('Season'), Episode: by('Episode'), Movie: by('Movie') };
  };

  it('importe tout le catalogue dans le bon ordre, avec les fichiers, et reste stable à la seconde exécution', async () => {
    const source = new FakeSource();
    const run = (at: Date) => new CatalogSync(catalog, logger, () => at, 25).run(source, 'full');

    const first = await run(T0);
    const e = expected();
    expect(first.items).toEqual({ Series: e.Series, Season: e.Season, Episode: e.Episode, Movie: e.Movie });
    expect(first).toMatchObject({ users: 6, libraries: 2, librariesSkipped: 0, archived: { users: 0, libraries: 0, items: 0 } });
    expect(await count('media_items')).toBe(e.total);
    expect(await count('media_items', ['is_placeholder', 1])).toBe(0);
    expect(await count('media_files')).toBe(e.Movie + e.Episode);
    expect(source.itemCalls.slice(0, 4).map((q) => q.types?.[0])).toEqual(['Series', 'Season', 'Episode', 'Movie']);

    const episode = await db.selectFrom('media_items').selectAll().where('type', '=', 'Episode').executeTakeFirstOrThrow();
    expect(episode.series_id).not.toBeNull();
    expect(episode.season_id).not.toBeNull();
    expect(episode.library_id).toBe(demoCatalog().libraries[1]?.id);

    const second = await run(new Date(T0.getTime() + 3_600_000));
    expect(second.archived).toEqual({ users: 0, libraries: 0, items: 0 });
    expect(await count('media_items')).toBe(e.total);
  });

  it('archive ce qui a disparu sans rien supprimer, et le réactive s il réapparaît', async () => {
    const source = new FakeSource();
    await new CatalogSync(catalog, logger, () => T0).run(source, 'full');
    const movie = demoCatalog().playable.find((item) => item.type === 'Movie');
    source.removed.add(movie?.id ?? '');

    const later = new Date(T0.getTime() + 86_400_000);
    const stats = await new CatalogSync(catalog, logger, () => later).run(source, 'full');
    expect(stats.archived.items).toBe(1);
    const archived = await db.selectFrom('media_items').select(['archived_at']).where('id', '=', movie?.id ?? '').executeTakeFirstOrThrow();
    expect(archived.archived_at).toEqual(later);
    expect(await count('media_items')).toBe(expected().total);

    source.removed.clear();
    await new CatalogSync(catalog, logger, () => new Date(later.getTime() + 1000)).run(source, 'full');
    const back = await db.selectFrom('media_items').select(['archived_at']).where('id', '=', movie?.id ?? '').executeTakeFirstOrThrow();
    expect(back.archived_at).toBeNull();
  });

  it('complète les fiches minimales et renseigne la bibliothèque des sessions existantes', async () => {
    const episode = demoCatalog().playable.find((item) => item.type === 'Episode') as MediaServerItem;
    const stubs = new CatalogStubRepository(db);
    await stubs.ensureUser({ id: 'a'.repeat(32), name: 'Alice' }, T0);
    await stubs.ensureItem(
      { itemId: episode.id, itemType: 'Episode', name: 'Nom provisoire', seriesId: episode.seriesId, seasonId: episode.seasonId, seriesName: 'Série provisoire', seasonName: null, indexNumber: 1, parentIndexNumber: 1, productionYear: null, runtimeTicks: null },
      T0,
    );
    await new PlaybackSessionRepository(db).insert({
      uid: '00000000-0000-4000-8000-0000000000aa', source: 'websocket', user_id: 'a'.repeat(32), item_id: episode.id,
      started_at: T0, last_event_at: T0, state: 'ended',
    });

    const stats = await new CatalogSync(catalog, logger, () => T0).run(new FakeSource(), 'full');
    expect(stats.placeholdersCompleted).toBe(3); // épisode, saison et série
    expect(stats.sessionsLibraryFilled).toBe(1);
    const item = await db.selectFrom('media_items').select(['name', 'is_placeholder', 'library_id']).where('id', '=', episode.id).executeTakeFirstOrThrow();
    expect(item).toEqual({ name: episode.name, is_placeholder: 0, library_id: demoCatalog().libraries[1]?.id });
  });

  it('ignore les bibliothèques hors périmètre (musique…) et crée les parents manquants', async () => {
    const source = new FakeSource();
    source.extraLibraries = [{ id: 'f'.repeat(32), name: 'Musique', collectionType: 'music', primaryImageTag: null }];
    const seriesLibrary = demoCatalog().libraries[1]?.id;
    const orphan = { ...(demoCatalog().playable.find((item) => item.type === 'Episode') as MediaServerItem), id: 'e'.repeat(32), seasonId: 'd'.repeat(32), seasonName: 'Saison perdue' };
    source.overrideItems = (query) => (query.libraryId === seriesLibrary && query.types?.[0] === 'Episode' && query.startIndex === 0 ? [orphan] : null);

    const stats = await new CatalogSync(catalog, logger, () => T0).run(source, 'full');
    expect(stats.librariesSkipped).toBe(1);
    expect(source.itemCalls.some((q) => q.libraryId === 'f'.repeat(32))).toBe(false);
    const parent = await db.selectFrom('media_items').select(['type', 'name', 'is_placeholder']).where('id', '=', 'd'.repeat(32)).executeTakeFirstOrThrow();
    expect(parent).toEqual({ type: 'Season', name: 'Saison perdue', is_placeholder: 1 });
  });

  it('en mode « récent », ne demande que les éléments modifiés depuis la date donnée et n archive rien', async () => {
    const source = new FakeSource();
    const since = new Date('2026-06-01T00:00:00Z');
    const stats = await new CatalogSync(catalog, logger, () => T0).run(source, 'recent', since);
    expect(source.itemCalls.every((q) => q.minDateLastSaved?.getTime() === since.getTime())).toBe(true);
    expect(stats.mode).toBe('recent');
    expect(stats.items.Movie).toBeLessThan(expected().Movie);
  });
});

describe('rattrapage par le journal d activité', () => {
  const USER = 'b'.repeat(32);
  const ITEM = 'c'.repeat(32);
  let id = 1000;
  const entry = (type: string, at: Date): ActivityEntry => ({ id: id++, type, date: at, userId: USER, itemId: ITEM, name: '', raw: { Id: id, Type: type } });
  const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

  function reconciler(now: Date) {
    return new ActivityReconciler({
      sync,
      sessions: new PlaybackSessionRepository(db),
      catalog: new CatalogStubRepository(db),
      eventStore: new EventStore(new PlaybackEventRepository(db), logger),
      logger,
      now: () => now,
    });
  }

  it('ne rattrape pas le passé au premier lancement (l historique relève de l import)', async () => {
    const source = new FakeSource();
    source.activity = [entry('VideoPlayback', minutes(-60)), entry('VideoPlaybackStopped', minutes(-30))];
    const stats = await reconciler(T0).run(source);
    expect(stats).toMatchObject({ initialized: true, sessionsCreated: 0 });
    expect(await sync.getState(ACTIVITY_CURSOR_KEY)).toBe(T0.toISOString());
    expect(await count('playback_sessions')).toBe(0);
  });

  it('crée une session estimée pour une lecture manquée, puis ne recrée rien à la relance', async () => {
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const source = new FakeSource();
    source.activity = [entry('VideoPlayback', minutes(10)), entry('VideoPlaybackStopped', minutes(52))];

    const stats = await reconciler(minutes(60)).run(source);
    expect(stats).toMatchObject({ pairs: 1, sessionsCreated: 1, alreadyCovered: 0 });
    const session = await db.selectFrom('playback_sessions').selectAll().executeTakeFirstOrThrow();
    expect(session).toMatchObject({ source: 'activity_log', is_estimated: 1, state: 'ended', user_id: USER, item_id: ITEM, play_duration_ms: 42 * 60_000 });
    const events = await db.selectFrom('playback_events').select(['type', 'source', 'session_id']).orderBy('id').execute();
    expect(events).toEqual([
      { type: 'start', source: 'activity_log', session_id: session.id },
      { type: 'stop', source: 'activity_log', session_id: session.id },
    ]);
    expect(await sync.getState(ACTIVITY_CURSOR_KEY)).toBe(minutes(52).toISOString());

    const again = await reconciler(minutes(75)).run(source);
    expect(again).toMatchObject({ sessionsCreated: 0, alreadyProcessed: 1 });
    expect(await count('playback_sessions')).toBe(1);
  });

  it('demande la position à Jellyfin : départ = fin − temps joué, seulement si l’état date de cette lecture', async () => {
    const TICKS_PER_MINUTE = 600_000_000;
    const positions = () => db.selectFrom('playback_sessions').select(['start_position_ticks', 'end_position_ticks', 'max_position_ticks']).orderBy('id').execute();
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const source = new FakeSource();
    // Lecture de 42 min arrêtée à 60 min dans le média : elle avait commencé à 18 min (reprise).
    source.activity = [entry('VideoPlayback', minutes(10)), entry('VideoPlaybackStopped', minutes(52))];
    source.userData = { playbackPositionTicks: 60 * TICKS_PER_MINUTE, played: false, lastPlayedDate: minutes(52) };
    await reconciler(minutes(60)).run(source);
    expect(await positions()).toEqual([{ start_position_ticks: 18 * TICKS_PER_MINUTE, end_position_ticks: 60 * TICKS_PER_MINUTE, max_position_ticks: 60 * TICKS_PER_MINUTE }]);

    // Média relu depuis (date plus récente) : la position n'est pas celle de cette lecture.
    source.activity.push(entry('VideoPlayback', minutes(70)), entry('VideoPlaybackStopped', minutes(80)));
    source.userData = { playbackPositionTicks: 5 * TICKS_PER_MINUTE, played: false, lastPlayedDate: minutes(200) };
    await reconciler(minutes(90)).run(source);
    // Jellyfin indisponible : la lecture est rattrapée quand même, sans position.
    source.activity.push(entry('VideoPlayback', minutes(100)), entry('VideoPlaybackStopped', minutes(110)));
    source.userData = new Error('Jellyfin injoignable');
    await reconciler(minutes(120)).run(source);
    expect((await positions()).slice(1)).toEqual([
      { start_position_ticks: null, end_position_ticks: null, max_position_ticks: null },
      { start_position_ticks: null, end_position_ticks: null, max_position_ticks: null },
    ]);
  });

  it("ne crée rien si une session suivie en direct couvre déjà la lecture", async () => {
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const stubs = new CatalogStubRepository(db);
    await stubs.ensureUser({ id: USER, name: 'Bob' }, T0);
    await stubs.ensureItem({ itemId: ITEM, itemType: 'Movie', name: 'Film', seriesId: null, seasonId: null, seriesName: null, seasonName: null, indexNumber: null, parentIndexNumber: null, productionYear: null, runtimeTicks: null }, T0);
    const live = await new PlaybackSessionRepository(db).insert({
      uid: '00000000-0000-4000-8000-0000000000bb', source: 'websocket', user_id: USER, item_id: ITEM,
      started_at: minutes(10), ended_at: minutes(51), last_event_at: minutes(51), state: 'ended',
    });
    const source = new FakeSource();
    source.activity = [entry('VideoPlayback', minutes(10)), entry('VideoPlaybackStopped', minutes(52))];

    expect(await reconciler(minutes(60)).run(source)).toMatchObject({ alreadyCovered: 1, sessionsCreated: 0 });
    expect(await count('playback_sessions')).toBe(1);
    const linked = await db.selectFrom('playback_events').select('session_id').execute();
    expect(linked.every((e) => e.session_id === live)).toBe(true);
  });

  it('rattrape une reprise faite peu après l’arrêt d’une lecture suivie en direct (23 s plus tard)', async () => {
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const stubs = new CatalogStubRepository(db);
    await stubs.ensureUser({ id: USER, name: 'Bob' }, T0);
    await stubs.ensureItem({ itemId: ITEM, itemType: 'Movie', name: 'Film', seriesId: null, seasonId: null, seriesName: null, seasonName: null, indexNumber: null, parentIndexNumber: null, productionYear: null, runtimeTicks: null }, T0);
    const second = (n: number) => new Date(T0.getTime() + n * 1000);
    await stubs.ensureDevice({ id: 'firefox-1', name: 'Firefox', client: 'Jellyfin Web', appVersion: '12.4.0' }, T0);
    // Suivie en direct de 10 min à 13 min, sur Firefox ; le journal la donne à 0,7 s près.
    const live = await new PlaybackSessionRepository(db).insert({
      uid: '00000000-0000-4000-8000-0000000000cc', source: 'websocket', user_id: USER, item_id: ITEM, device_id: 'firefox-1', client: 'Jellyfin Web',
      started_at: second(600.7), ended_at: second(780.7), last_event_at: second(780.7), state: 'ended',
    });
    const source = new FakeSource();
    const named = (type: string, at: Date, name: string) => ({ ...entry(type, at), name });
    source.activity = [
      named('VideoPlayback', second(600), 'Bob est en train de lire Film sur Firefox'), entry('VideoPlaybackStopped', second(780)),
      // Reprise 23 s après l'arrêt, backend arrêté : à rattraper, appareil retrouvé dans la phrase du journal.
      named('VideoPlayback', second(803), 'Bob est en train de lire Film sur Firefox'), entry('VideoPlaybackStopped', second(1000)),
    ];

    expect(await reconciler(minutes(30)).run(source)).toMatchObject({ pairs: 2, alreadyCovered: 1, sessionsCreated: 1 });
    const sessions = await db.selectFrom('playback_sessions').select(['id', 'source', 'device_id', 'client']).orderBy('started_at').execute();
    expect(sessions).toEqual([
      { id: live, source: 'websocket', device_id: 'firefox-1', client: 'Jellyfin Web' },
      { id: expect.any(Number), source: 'activity_log', device_id: 'firefox-1', client: 'Jellyfin Web' },
    ]);
  });

  it('rattache démarrage et arrêt du journal aux plus proches de deux lectures enchaînées à 3 s', async () => {
    // Cas réel (Wholphin, 19/12/2026) : 38 s en transcodage, puis reprise en lecture directe 3 s plus tard.
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const stubs = new CatalogStubRepository(db);
    await stubs.ensureUser({ id: USER, name: 'Bob' }, T0);
    await stubs.ensureItem({ itemId: ITEM, itemType: 'Movie', name: 'Film', seriesId: null, seasonId: null, seriesName: null, seasonName: null, indexNumber: null, parentIndexNumber: null, productionYear: null, runtimeTicks: null }, T0);
    const second = (n: number) => new Date(T0.getTime() + n * 1000);
    const repository = new PlaybackSessionRepository(db);
    const first = await repository.insert({
      uid: '00000000-0000-4000-8000-0000000000d1', source: 'websocket', user_id: USER, item_id: ITEM,
      started_at: second(600.03), ended_at: second(638.13), last_event_at: second(638.13), state: 'ended',
    });
    const resumed = await repository.insert({
      uid: '00000000-0000-4000-8000-0000000000d2', source: 'websocket', user_id: USER, item_id: ITEM,
      started_at: second(640.8), ended_at: second(7741.8), last_event_at: second(7741.8), state: 'ended',
    });
    const source = new FakeSource();
    source.activity = [
      entry('VideoPlayback', second(600)), entry('VideoPlaybackStopped', second(638.1)),
      entry('VideoPlayback', second(640.8)), entry('VideoPlaybackStopped', second(7741.77)),
    ];

    expect(await reconciler(second(8000)).run(source)).toMatchObject({ pairs: 2, alreadyCovered: 2, sessionsCreated: 0 });
    const events = await db.selectFrom('playback_events').select('session_id').orderBy('occurred_at').execute();
    expect(events.map((e) => e.session_id)).toEqual([first, first, resumed, resumed]);
  });

  it('lecture vue en trois morceaux en direct : démarrage au premier, arrêt au dernier', async () => {
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const stubs = new CatalogStubRepository(db);
    await stubs.ensureUser({ id: USER, name: 'Bob' }, T0);
    await stubs.ensureItem({ itemId: ITEM, itemType: 'Movie', name: 'Film', seriesId: null, seasonId: null, seriesName: null, seasonName: null, indexNumber: null, parentIndexNumber: null, productionYear: null, runtimeTicks: null }, T0);
    const second = (n: number) => new Date(T0.getTime() + n * 1000);
    const repository = new PlaybackSessionRepository(db);
    const piece = (n: number, start: number, end: number) =>
      repository.insert({
        uid: `00000000-0000-4000-8000-0000000000e${n}`, source: 'websocket', user_id: USER, item_id: ITEM,
        started_at: second(start), ended_at: second(end), last_event_at: second(end), state: 'ended',
      });
    const first = await piece(1, 600.004, 605.8);
    await piece(2, 607.05, 639.4);
    const last = await piece(3, 640.07, 7061.4);
    const source = new FakeSource();
    source.activity = [entry('VideoPlayback', second(600)), entry('VideoPlaybackStopped', second(7061.37))];

    expect(await reconciler(second(7200)).run(source)).toMatchObject({ alreadyCovered: 1, sessionsCreated: 0 });
    const events = await db.selectFrom('playback_events').select('session_id').orderBy('occurred_at').execute();
    expect(events.map((e) => e.session_id)).toEqual([first, last]);
  });

  it('garde le curseur sur une lecture commencée sans arrêt connu', async () => {
    await sync.setState(ACTIVITY_CURSOR_KEY, T0.toISOString());
    const source = new FakeSource();
    source.activity = [entry('VideoPlayback', minutes(20)), entry('UserSignedIn', minutes(40))];
    const stats = await reconciler(minutes(45)).run(source);
    expect(stats).toMatchObject({ pendingStarts: 1, cursor: minutes(20).toISOString() });
  });
});

describe('planificateur', () => {
  const jobs = (calls: string[], fail = false) => [
    {
      name: 'catalog_full',
      label: 'Catalogue complet',
      defaultIntervalMinutes: 60,
      run: async () => {
        calls.push('catalog_full');
        await new Promise((resolve) => setTimeout(resolve, 30));
        if (fail) throw new Error('Jellyfin injoignable');
        return { ok: true };
      },
    },
  ];

  it('crée les tâches, interrompt une exécution restée en cours et reprogramme la tâche', async () => {
    await sync.ensureJob('catalog_full', 60);
    await sync.startRun('catalog_full', 'schedule', new Date(T0.getTime() - 60_000));
    const scheduler = new JobScheduler(sync, jobs([]), logger, { tickMs: 3_600_000, firstRunDelayMs: 10_000 }, () => T0);
    await scheduler.start();
    await scheduler.stop();

    const [run] = await sync.listRuns({ limit: 1 });
    expect(run).toMatchObject({ status: 'interrupted', jobName: 'catalog_full' });
    const [job] = await sync.listJobs();
    expect(job).toMatchObject({ lastStatus: 'interrupted', nextRunAt: new Date(T0.getTime() + 10_000) });
  });

  it("exécute une tâche à l'échéance, enregistre son résultat et ne la duplique pas", async () => {
    const calls: string[] = [];
    let clock = T0;
    const scheduler = new JobScheduler(sync, jobs(calls), logger, { tickMs: 3_600_000, firstRunDelayMs: 0 }, () => clock);
    await scheduler.start();
    clock = new Date(T0.getTime() + 1000);
    await scheduler.tick();
    expect(scheduler.request('catalog_full')).toBe('already_queued');
    await scheduler.whenIdle();
    await scheduler.stop();

    expect(calls).toEqual(['catalog_full']);
    const [run] = await sync.listRuns({ limit: 5 });
    expect(run).toMatchObject({ status: 'success', trigger: 'schedule', stats: { ok: true } });
    const [job] = await sync.listJobs();
    expect(job).toMatchObject({ lastStatus: 'success', nextRunAt: new Date(clock.getTime() + 60 * 60_000) });
  });

  it('synchronise le catalogue dès que la connexion Jellyfin est enregistrée (premier lancement)', async () => {
    const calls: string[] = [];
    const other = (name: string) => ({ ...jobs(calls)[0]!, name, run: async () => (calls.push(name), { ok: true }) });
    // Au premier lancement, le catalogue a échoué au démarrage (pas de connexion) et revient demain.
    const scheduler = new JobScheduler(sync, [...jobs(calls), other('catalog_recent'), other('activity_reconcile')], logger, { tickMs: 3_600_000, firstRunDelayMs: 86_400_000 }, () => T0);
    scheduler.connectionChanged();
    expect(calls).toEqual([]); // planificateur non démarré (tests, commandes) : rien n'est lancé

    await scheduler.start();
    scheduler.connectionChanged();
    await scheduler.whenIdle();
    await scheduler.stop();
    expect(calls).toEqual(['catalog_full', 'catalog_recent', 'activity_reconcile']);
    const runs = await sync.listRuns({ limit: 5 });
    expect(runs.map((run) => run.trigger)).toEqual(['manual', 'manual', 'manual']);
  });

  it("enregistre l'échec d'une tâche avec son message, puis la reprogramme", async () => {
    const scheduler = new JobScheduler(sync, jobs([], true), logger, { tickMs: 3_600_000 }, () => T0);
    const result = await scheduler.runOnce('catalog_full');
    expect(result).toMatchObject({ status: 'failed', error: 'Jellyfin injoignable' });
    const [run] = await sync.listRuns({ limit: 1 });
    expect(run).toMatchObject({ status: 'failed', error: 'Jellyfin injoignable' });
    expect((await sync.listJobs())[0]).toMatchObject({ lastStatus: 'failed' });
  });

  it("n'est pas bloqué si l'exécution ne peut pas être enregistrée, et applique l'heure fixe d'une tâche", async () => {
    const calls: string[] = [];
    const nightly = { ...jobs(calls)[0]!, nextRunAt: async () => new Date('2030-01-01T03:00:00Z') };
    // Tâche sans ligne dans sync_jobs (non démarré) : l'enregistrement de l'exécution échoue (clé étrangère).
    const scheduler = new JobScheduler(sync, [nightly], logger, { tickMs: 3_600_000 }, () => T0);
    expect(scheduler.request('catalog_full')).toBe('accepted');
    await scheduler.whenIdle();
    expect(calls).toEqual([]);
    expect(await sync.listRuns({ limit: 5 })).toEqual([]);

    // La file n'est pas bloquée : la tâche suivante s'exécute, puis est reprogrammée à l'heure fixe.
    await sync.ensureJob('catalog_full', 60);
    expect(scheduler.request('catalog_full')).toBe('accepted');
    await scheduler.whenIdle();
    expect(calls).toEqual(['catalog_full']);
    expect((await sync.listJobs())[0]).toMatchObject({ lastStatus: 'success', nextRunAt: new Date('2030-01-01T03:00:00Z') });
  });
});

describe('API de synchronisation', () => {
  it('donne l état des tâches, leur historique, et lance une tâche à la demande', async () => {
    const password = 'secours-tres-long-123';
    const config = loadTestConfig({ DATA_SOURCE: 'demo' });
    const deps = buildDependencies(config, logger, db, { schedulerOptions: { tickMs: 3_600_000, firstRunDelayMs: 3_600_000 } });
    const app = createApp(deps);
    await deps.scheduler.start();
    try {
      expect((await request(app).get('/api/v1/sync/status')).status).toBe(401);
      await ensureTestAccount(db, 'secours', password);
      const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password });
      const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';

      const status = await request(app).get('/api/v1/sync/status').set('Cookie', cookie);
      expect(status.body.jobs.map((j: { name: string }) => j.name)).toEqual(['catalog_full', 'catalog_recent', 'activity_reconcile', 'stats_rebuild', 'backup']);

      const run = await request(app).post('/api/v1/sync/jobs/catalog_full/run').set('X-Requested-With', 'jellyfin-stat').set('Cookie', cookie);
      expect(run.status).toBe(202);
      const duplicate = await request(app).post('/api/v1/sync/jobs/catalog_full/run').set('X-Requested-With', 'jellyfin-stat').set('Cookie', cookie);
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error.code).toBe('CONFLICT');
      await deps.scheduler.whenIdle();

      const runs = await request(app).get('/api/v1/sync/runs?job=catalog_full').set('Cookie', cookie);
      expect(runs.body.items[0]).toMatchObject({ jobName: 'catalog_full', status: 'success', trigger: 'manual', stats: { mode: 'full', libraries: 2 } });

      const unknown = await request(app).post('/api/v1/sync/jobs/inconnue/run').set('X-Requested-With', 'jellyfin-stat').set('Cookie', cookie);
      expect(unknown.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      await deps.scheduler.stop();
    }
  });
});

describe('historique de démonstration', () => {
  it('rejoue des lectures simulées à travers la chaîne réelle (événements et sessions cohérents)', async () => {
    await new CatalogSync(catalog, logger, () => T0).run(new DemoClient(), 'full');
    const sessions = new PlaybackSessionRepository(db);
    const builder = new SessionBuilder({ sessions, catalog: new CatalogStubRepository(db), logger });
    await builder.initialize();
    const stats = await replayDemoHistory(new EventStore(new PlaybackEventRepository(db), logger), builder, {
      from: new Date(T0.getTime() - 6 * 3_600_000),
      to: T0,
      stepMs: 60_000,
    });
    expect(stats.snapshots).toBe(361);

    const rows = await db.selectFrom('playback_sessions').selectAll().execute();
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.every((s) => s.source === 'demo' && s.library_id !== null)).toBe(true);
    const ended = rows.filter((s) => s.state === 'ended');
    expect(ended.length).toBeGreaterThan(0);
    expect(ended.every((s) => s.play_duration_ms > 0 && s.ended_at !== null && s.ended_at >= s.started_at)).toBe(true);
    const orphans = await db.selectFrom('playback_events').select('id').where('session_id', 'is', null).execute();
    expect(orphans).toHaveLength(0);
  });
});
