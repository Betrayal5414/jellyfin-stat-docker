import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies } from '../../../src/container.js';
import { JellystatImporter, type ImportReport } from '../../../src/importers/jellystat/importer.js';
import { createLogger } from '../../../src/lib/logger.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/** Export Jellystat FICTIF couvrant les cas particuliers (voir test/fixtures/jellystat/sample.jsonl). */
const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/jellystat/sample.jsonl');
const id = (prefix: string) => prefix.padEnd(32, '0');
const [L_MOV, L_TV, L_MUS, M1, M2, S1, A1, SE1, E2, U1, U3, EX, SX, SEX, MX] = [
  'a1', 'a2', 'a3', 'b1', 'b2', 'c1', 'd1', 'e1', 'f2', '11', '13', 'f9', 'c9', 'e9', 'b9',
].map(id) as [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string];
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const NOW = new Date('2026-11-24T10:00:00.000Z');

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const TABLES = [
  'import_issues', 'import_runs', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'devices', 'users', 'libraries', 'auth_sessions',
];
beforeEach(() => truncate(db, TABLES));
afterAll(() => db.destroy());

const importer = () => new JellystatImporter(db, logger, () => NOW);
const count = async (table: 'playback_sessions' | 'media_items' | 'users' | 'libraries' | 'devices' | 'playback_events' | 'media_files') =>
  Number((await db.selectFrom(table).select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);

function expectFixtureReport(report: ImportReport): void {
  expect(report.linesRead).toBe(36);
  expect(report.invalidLines).toBe(1);
  expect(report.tables).toMatchObject({
    jf_libraries: { read: 3, imported: 3 },
    jf_library_items: { read: 5, imported: 3, outOfScope: 1, invalid: 1 },
    jf_library_seasons: { read: 2, imported: 2 },
    jf_library_episodes: { read: 3, imported: 2, duplicates: 1 },
    jf_users: { read: 2, imported: 2 },
    jf_playback_activity: { read: 8, imported: 6, duplicates: 1, invalid: 1, overlapping: 0 },
    jf_playback_reporting_plugin_data: { read: 0 },
    jf_item_info: { read: 3, imported: 2, outOfScope: 1 },
    jf_inconnue: { read: 1, invalid: 1 },
  });
  expect(report.placeholders).toEqual({ users: 1, items: 4 });
  expect(report.devicesCreated).toBe(3);
  expect(report.eventsCreated).toBe(6);
  expect(report.issuesByCode).toEqual({
    ROW_INVALID: 2,
    EPISODE_LISTED_TWICE: 1,
    LINE_INVALID: 1,
    UNKNOWN_TABLE: 1,
    OUT_OF_SCOPE_ITEMS: 1,
    OUT_OF_SCOPE_FILES: 1,
  });
}

describe('import Jellystat', () => {
  it("simule l'import sans rien enregistrer, avec le même rapport que l'import réel", async () => {
    const report = await importer().run(FIXTURE, 'dry_run');
    expect(report.mode).toBe('dry_run');
    expectFixtureReport(report);
    for (const table of ['playback_sessions', 'media_items', 'users', 'libraries', 'devices', 'playback_events'] as const) {
      expect(await count(table)).toBe(0);
    }
    const run = await db.selectFrom('import_runs').selectAll().executeTakeFirstOrThrow();
    expect(run).toMatchObject({ mode: 'dry_run', status: 'success', file_name: 'sample.jsonl' });
    expect(await db.selectFrom('import_issues').selectAll().execute()).toHaveLength(7);
  });

  it('importe le catalogue, les utilisateurs et les lectures en sessions estimées', async () => {
    expectFixtureReport(await importer().run(FIXTURE, 'apply'));

    const first = await db.selectFrom('playback_sessions').selectAll().where('legacy_id', '=', uuid(1)).executeTakeFirstOrThrow();
    expect(first).toMatchObject({
      source: 'jellystat_import',
      state: 'ended',
      end_reason: 'imported',
      is_estimated: 1,
      user_id: U1,
      item_id: M1,
      library_id: L_MOV,
      device_id: 'appareil-1',
      play_method: 'DirectPlay',
      play_duration_ms: 3_600_000,
      pause_duration_ms: 0,
      // Position notée par Jellystat à la détection de la lecture : le départ.
      start_position_ticks: 0,
      runtime_ticks: 72_000_000_000,
      jellyfin_session_id: null,
    });
    expect(first.ended_at).toEqual(new Date('2026-01-10T21:00:00.000Z'));
    expect(first.started_at).toEqual(new Date('2026-01-10T20:00:00.000Z')); // fin − durée

    const episode = await db.selectFrom('playback_sessions').selectAll().where('legacy_id', '=', uuid(2)).executeTakeFirstOrThrow();
    expect(episode).toMatchObject({ series_id: S1, season_id: SE1, library_id: L_TV });
    const short = await db.selectFrom('playback_sessions').select('play_duration_ms').where('legacy_id', '=', uuid(3)).executeTakeFirstOrThrow();
    expect(short.play_duration_ms).toBe(2000);

    const event = await db.selectFrom('playback_events').selectAll().where('session_id', '=', first.id).executeTakeFirstOrThrow();
    expect(event).toMatchObject({ type: 'imported', source: 'jellystat_import' });
    expect(JSON.parse(event.payload ?? '{}')).toMatchObject({ Id: uuid(1), PlaybackDuration: '3600', NowPlayingItemName: 'Le Phare oublié' });
  });

  it('reprend la position de départ notée par Jellystat, et ignore une position négative', async () => {
    // Copie de l'échantillon : position réelle sur la lecture 1, négative sur la lecture 2 (vu dans l'export réel).
    const lines = (await readFile(FIXTURE, 'utf8')).split('\n').map((line) => {
      if (line.includes(`"Id":"${uuid(1)}"`)) return line.replace('"PositionTicks":0', '"PositionTicks":12056600000');
      if (line.includes(`"Id":"${uuid(2)}"`)) return line.replace('"PositionTicks":0', '"PositionTicks":-10000');
      return line;
    });
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'jfs-import-')), 'positions.jsonl');
    await writeFile(file, lines.join('\n'));
    await importer().run(file, 'apply');

    const start = async (legacyId: string) =>
      (await db.selectFrom('playback_sessions').select('start_position_ticks').where('legacy_id', '=', legacyId).executeTakeFirstOrThrow()).start_position_ticks;
    expect(Number(await start(uuid(1)))).toBe(12_056_600_000);
    expect(await start(uuid(2))).toBeNull();
  });

  it('crée les fiches minimales des médias disparus et des utilisateurs inconnus', async () => {
    await importer().run(FIXTURE, 'apply');
    const placeholders = await db.selectFrom('media_items').select(['id', 'type', 'name', 'series_id', 'season_id']).where('is_placeholder', '=', 1).orderBy('id').execute();
    expect(placeholders).toEqual([
      { id: MX, type: 'Movie', name: 'Film disparu', series_id: null, season_id: null },
      { id: SX, type: 'Series', name: 'Série disparue', series_id: null, season_id: null },
      { id: SEX, type: 'Season', name: 'Saison', series_id: SX, season_id: null },
      { id: EX, type: 'Episode', name: 'Épisode disparu', series_id: SX, season_id: SEX },
    ]);
    expect((await db.selectFrom('users').select('name').where('id', '=', U3).executeTakeFirstOrThrow()).name).toBe('Chloé');
  });

  it('respecte le périmètre et les particularités de l export', async () => {
    await importer().run(FIXTURE, 'apply');
    expect(await db.selectFrom('media_items').select('id').where('id', '=', A1).executeTakeFirst()).toBeUndefined(); // audio
    expect(await count('media_files')).toBe(2);
    const e2 = await db.selectFrom('media_items').select('season_id').where('id', '=', E2).executeTakeFirstOrThrow();
    expect(e2.season_id).toBe(SE1); // première occurrence conservée
    const archived = await db.selectFrom('media_items').select('archived_at').where('id', '=', M2).executeTakeFirstOrThrow();
    expect(archived.archived_at).toEqual(NOW);
    const music = await db.selectFrom('libraries').select('archived_at').where('id', '=', L_MUS).executeTakeFirstOrThrow();
    expect(music.archived_at).toEqual(NOW);
  });

  it('peut être relancé sans créer aucun doublon', async () => {
    await importer().run(FIXTURE, 'apply');
    const sessions = await count('playback_sessions');
    const second = await importer().run(FIXTURE, 'apply');
    expect(second.file.previousApplies).toBe(1);
    expect(second.tables['jf_playback_activity']).toMatchObject({ imported: 0, duplicates: 7 });
    expect(second.tables['jf_library_items']).toMatchObject({ imported: 0, existing: 3 });
    expect(second.eventsCreated).toBe(0);
    expect(await count('playback_sessions')).toBe(sessions);
  });

  it("n'écrase jamais une donnée déjà synchronisée depuis Jellyfin", async () => {
    await db.insertInto('libraries').values({ id: L_MOV, name: 'Films (Jellyfin)', first_seen_at: NOW, last_synced_at: NOW }).execute();
    await db
      .insertInto('media_items')
      .values({ id: M1, type: 'Movie', library_id: L_MOV, name: 'Titre à jour dans Jellyfin', runtime_ticks: 1, first_seen_at: NOW, last_synced_at: NOW })
      .execute();
    const report = await importer().run(FIXTURE, 'apply');
    expect(report.tables['jf_libraries']).toMatchObject({ imported: 2, existing: 1 });
    expect(report.tables['jf_library_items']).toMatchObject({ imported: 2, existing: 1 });
    const item = await db.selectFrom('media_items').select(['name', 'runtime_ticks']).where('id', '=', M1).executeTakeFirstOrThrow();
    expect(item).toEqual({ name: 'Titre à jour dans Jellyfin', runtime_ticks: 1 });
  });

  it("n'importe pas une lecture déjà enregistrée par le suivi en direct (aucun double comptage)", async () => {
    await db.insertInto('users').values({ id: U1, name: 'Alice', first_seen_at: NOW, last_synced_at: NOW }).execute();
    await db.insertInto('media_items').values({ id: M1, type: 'Movie', name: 'Film', first_seen_at: NOW, last_synced_at: NOW }).execute();
    await db
      .insertInto('playback_sessions')
      .values({
        uid: '00000000-0000-4000-8000-0000000000ff', source: 'websocket', user_id: U1, item_id: M1,
        started_at: new Date('2026-01-10T20:01:00.000Z'), ended_at: new Date('2026-01-10T20:59:00.000Z'),
        last_event_at: new Date('2026-01-10T20:59:00.000Z'), state: 'ended',
      })
      .execute();
    const report = await importer().run(FIXTURE, 'apply');
    // La lecture n° 1 figure deux fois dans l'export : les deux lignes recouvrent la session en direct.
    expect(report.tables['jf_playback_activity']).toMatchObject({ imported: 5, overlapping: 2, duplicates: 0 });
    expect(report.issuesByCode['ALREADY_TRACKED']).toBe(2);
    expect(await db.selectFrom('playback_sessions').select('id').where('legacy_id', '=', uuid(1)).executeTakeFirst()).toBeUndefined();
  });
});

describe('API des imports', () => {
  it('liste les imports et donne le rapport détaillé avec les anomalies', async () => {
    const password = 'secours-tres-long-123';
    const config = loadTestConfig();
    const app = createApp(buildDependencies(config, logger, db));
    const report = await importer().run(FIXTURE, 'dry_run');

    expect((await request(app).get('/api/v1/imports')).status).toBe(401);
    await ensureTestAccount(db, 'secours', password);
    const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';

    const list = await request(app).get('/api/v1/imports').set('Cookie', cookie);
    expect(list.body.items[0]).toMatchObject({ id: report.runId, mode: 'dry_run', status: 'success', fileName: 'sample.jsonl' });

    const detail = await request(app).get(`/api/v1/imports/${report.runId}`).set('Cookie', cookie);
    expect(detail.body.run.report).toMatchObject({ linesRead: 36, eventsCreated: 6 });
    expect(detail.body.issues.map((i: { code: string }) => i.code)).toContain('EPISODE_LISTED_TWICE');
    expect((await request(app).get('/api/v1/imports/999999').set('Cookie', cookie)).status).toBe(404);
  });
});
