import type { Express } from 'express';
import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip, gunzipSync, gzipSync } from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { MIGRATIONS, getPendingMigrations } from '../../../src/db/migrator.js';
import { createLogger } from '../../../src/lib/logger.js';
import { SystemRepository } from '../../../src/repositories/system.repository.js';
import { writeSqlBackup } from '../../../src/services/backups/backup-service.js';
import { runRestore } from '../../../src/services/backups/mariadb-tools.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Phase 21 (sauvegardes), sur la base de test réelle et les outils MariaDB du conteneur Docker :
 * - critère de la phase : sauvegarde, modification des données, restauration → compteurs identiques ;
 * - export JSONL, rotation, API (liste, lancement, téléchargement, réglages), outil absent ;
 * - restauration depuis l'interface : maintenance, sauvegarde de sécurité, refus, retour en arrière.
 */

const id = (prefix: string) => prefix.padEnd(32, '0');
const MINUTE = 60_000;
const PASSWORD = 'secours-tres-long-123';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };
const TABLES = [
  'stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'users', 'libraries',
  'devices', 'app_settings', 'sync_runs', 'sync_jobs', 'auth_sessions', 'backup_runs', 'import_issues', 'import_runs',
];

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
let clock = new Date('2026-11-24T12:00:00.000Z');
let directory: string;
let deps: AppDependencies;
let app: Express;
let cookie: string;

function build(overrides: Record<string, string> = {}): void {
  const config = loadTestConfig({ BACKUP_DIR: directory, ...overrides });
  deps = buildDependencies(config, logger, db, { now: () => clock });
  app = createApp(deps);
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'jfs-sauvegardes-'));
  clock = new Date('2026-11-24T12:00:00.000Z');
  await truncate(db, TABLES);
  await seed();
  build();
  // Créée au démarrage du planificateur en production (non démarré ici).
  await deps.syncRepository.ensureJob('backup', 24 * 60, 3);
  await ensureTestAccount(db, 'secours', PASSWORD);
  const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
  cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
});

afterAll(async () => {
  await db.destroy();
});

const api = (method: 'get' | 'post' | 'put' | 'delete', url: string) => {
  const call = request(app)[method](`/api/v1${url}`).set('Cookie', cookie);
  return method === 'get' ? call : call.set(CSRF);
};

async function seed(): Promise<void> {
  const seen = { first_seen_at: clock, last_synced_at: clock };
  await db.insertInto('libraries').values({ id: id('a1'), name: 'Films', collection_type: 'movies', ...seen }).execute();
  await db.insertInto('users').values([{ id: id('b1'), name: 'Alice', ...seen }, { id: id('b2'), name: 'Bruno', ...seen }]).execute();
  await db
    .insertInto('media_items')
    .values({ id: id('c1'), type: 'Movie', name: 'Film « accentué » été', library_id: id('a1'), genres: JSON.stringify(['Drame']), ...seen })
    .execute();
  for (const [n, user] of [[1, 'b1'], [2, 'b2']] as const) {
    const startedAt = new Date(clock.getTime() - n * 60 * MINUTE);
    const result = await db
      .insertInto('playback_sessions')
      .values({
        uid: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        source: 'websocket',
        user_id: id(user),
        item_id: id('c1'),
        library_id: id('a1'),
        started_at: startedAt,
        ended_at: new Date(startedAt.getTime() + 40 * MINUTE),
        last_event_at: new Date(startedAt.getTime() + 40 * MINUTE),
        state: 'ended',
        play_duration_ms: 40 * MINUTE,
      })
      .executeTakeFirstOrThrow();
    await db
      .insertInto('playback_events')
      .values({
        event_uid: `evenement-sauvegarde-${n}`.padEnd(40, '0'),
        session_id: Number(result.insertId),
        type: 'start',
        source: 'websocket',
        occurred_at: startedAt,
        received_at: startedAt,
        payload: JSON.stringify({ NowPlayingItem: { Name: 'Film « accentué » été' } }),
      })
      .execute();
  }
  await db.insertInto('app_settings').values({ key: 'stats', value: JSON.stringify({ minPlaySeconds: 30, completionPercent: 90, resumeWindowHours: 4, timezone: 'Europe/Paris', version: 2 }) }).execute();
}

async function readJsonl(file: string): Promise<Record<string, unknown>[]> {
  const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
  const records: Record<string, unknown>[] = [];
  for await (const line of lines) records.push(JSON.parse(line) as Record<string, unknown>);
  return records;
}

async function snapshot(): Promise<string> {
  const counts = (await new SystemRepository(db).overview()).counts;
  const sessions = await db.selectFrom('playback_sessions').selectAll().orderBy('id').execute();
  const events = await db.selectFrom('playback_events').selectAll().orderBy('id').execute();
  const items = await db.selectFrom('media_items').selectAll().orderBy('id').execute();
  const settings = await db.selectFrom('app_settings').select(['key', 'value']).orderBy('key').execute();
  return JSON.stringify({ counts, sessions, events, items, settings });
}

describe('sauvegarde puis restauration (critère de la phase)', () => {
  it('redonne exactement les mêmes données après modification de la base', async () => {
    await deps.statsUpdater.rebuildAll();
    const before = await snapshot();

    const result = await deps.scheduler.runOnce('backup');
    expect(result.status).toBe('success');
    const sqlFile = readdirSync(directory).find((file) => file.endsWith('.sql.gz'))!;
    expect(sqlFile).toMatch(/^jellyfin-stat-jellyfin_stat_test-20261124-120000\.sql\.gz$/);

    // Dégâts : lectures supprimées, un média renommé, un paramètre modifié.
    await truncate(db, ['stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions']);
    await db.updateTable('media_items').set({ name: 'Renommé' }).execute();
    await db.updateTable('app_settings').set({ value: JSON.stringify({ abime: true }) }).where('key', '=', 'stats').execute();
    expect(await snapshot()).not.toBe(before);

    const config = loadTestConfig();
    await runRestore({ tools: config.backupTools, db: config.db }, createReadStream(path.join(directory, sqlFile)).pipe(createGunzip()));

    expect(await snapshot()).toBe(before);
    expect(await getPendingMigrations(db)).toEqual([]);
  });
});

describe('export JSONL', () => {
  it('contient un en-tête puis chaque enregistrement des tables de données, JSON décodé', async () => {
    await deps.scheduler.runOnce('backup');
    const jsonl = readdirSync(directory).find((file) => file.endsWith('.jsonl.gz'))!;
    const [header, ...records] = await readJsonl(path.join(directory, jsonl));
    expect(header).toMatchObject({ format: 'jellyfin-stat-export', version: 1, schema: Object.keys(MIGRATIONS).at(-1), exportedAt: clock.toISOString() });
    const byTable = (table: string) => records.filter((record) => record['table'] === table);
    expect(byTable('users')).toHaveLength(2);
    expect(byTable('playback_sessions')).toHaveLength(2);
    expect(byTable('playback_events')).toHaveLength(2);
    expect((byTable('media_items')[0]!['row'] as { name: string; genres: unknown }).name).toBe('Film « accentué » été');
    expect((byTable('media_items')[0]!['row'] as { genres: unknown }).genres).toEqual(['Drame']);
    expect((byTable('playback_events')[0]!['row'] as { payload: unknown }).payload).toEqual({ NowPlayingItem: { Name: 'Film « accentué » été' } });
    // Ni jetons de connexion ni paramètres (clé API chiffrée) dans l'export lisible.
    expect(records.some((record) => record['table'] === 'auth_sessions' || record['table'] === 'app_settings')).toBe(false);
  });
});

describe('rotation', () => {
  it('ne garde que les N sauvegardes les plus récentes, avec leurs deux fichiers', async () => {
    await deps.backupSettings.update({ retention: 2 });
    for (let n = 0; n < 3; n += 1) {
      clock = new Date(clock.getTime() + 60 * MINUTE);
      expect((await deps.scheduler.runOnce('backup')).status).toBe('success');
    }
    const files = readdirSync(directory).sort();
    expect(files).toEqual([
      'jellyfin-stat-jellyfin_stat_test-20261124-140000.jsonl.gz',
      'jellyfin-stat-jellyfin_stat_test-20261124-140000.sql.gz',
      'jellyfin-stat-jellyfin_stat_test-20261124-150000.jsonl.gz',
      'jellyfin-stat-jellyfin_stat_test-20261124-150000.sql.gz',
    ]);
    // Seules les sauvegardes présentes sont listées, une par sauvegarde.
    const list = (await api('get', '/backups')).body as { items: { id: string; createdAt: string; sql: unknown; jsonl: unknown }[] };
    expect(list.items.map((item) => item.id)).toEqual(['jellyfin-stat-jellyfin_stat_test-20261124-150000', 'jellyfin-stat-jellyfin_stat_test-20261124-140000']);
    expect(list.items[0]).toMatchObject({ createdAt: '2026-11-24T15:00:00.000Z', beforeRestore: false });
    expect(list.items.every((item) => item.sql && item.jsonl)).toBe(true);
  });

  it('garde la sauvegarde prise avant une migration, listée comme telle', async () => {
    const name = await writeSqlBackup({ tools: deps.config.backupTools, db: deps.config.db }, directory, clock);
    await deps.backupSettings.update({ retention: 1 });
    for (let n = 0; n < 2; n += 1) {
      clock = new Date(clock.getTime() + 60 * MINUTE);
      expect((await deps.scheduler.runOnce('backup')).status).toBe('success');
    }
    expect(readdirSync(directory)).toContain(name);
    const list = (await api('get', '/backups')).body as { items: { id: string; beforeMigration: boolean; beforeRestore: boolean; imported: boolean }[] };
    expect(list.items.find((item) => `${item.id}.sql.gz` === name)).toMatchObject({ beforeMigration: true, beforeRestore: false, imported: false });
    expect(gunzipSync(readFileSync(path.join(directory, name))).toString()).toContain('CREATE TABLE');
  });
});

const binary = (call: request.Test) =>
  call.buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });

describe('API des sauvegardes', () => {
  it('lance une sauvegarde, la liste et télécharge chacun de ses fichiers', async () => {
    const run = await api('post', '/backups');
    expect(run.status).toBe(202);
    await deps.scheduler.whenIdle();

    const list = await api('get', '/backups');
    expect(list.status).toBe(200);
    expect(list.body.settings).toEqual({ frequency: 'daily', retention: 5 });
    expect(list.body.job).toMatchObject({ name: 'backup', schedule: 'daily', dailyHour: 3 });
    expect(list.body).toMatchObject({ lastFailure: null, restore: null, databaseName: 'jellyfin_stat_test' });
    const [backup] = list.body.items as { id: string; sql: { fileName: string; sizeBytes: number }; jsonl: { fileName: string } }[];
    expect(backup!.sql.fileName).toBe(`${backup!.id}.sql.gz`);
    expect(backup!.sql.sizeBytes).toBeGreaterThan(0);

    const sql = await binary(api('get', `/backups/${backup!.id}/download?format=sql`));
    expect(sql.status).toBe(200);
    expect(sql.headers['content-type']).toBe('application/gzip');
    expect(sql.headers['content-disposition']).toBe(`attachment; filename="${backup!.id}.sql.gz"`);
    expect(gunzipSync(sql.body as Buffer).toString('utf8')).toContain('CREATE TABLE `playback_sessions`');

    const jsonl = await binary(api('get', `/backups/${backup!.id}/download?format=jsonl`));
    expect(jsonl.headers['content-disposition']).toBe(`attachment; filename="${backup!.id}.jsonl.gz"`);
    expect(gunzipSync(jsonl.body as Buffer).toString('utf8')).toContain('"format":"jellyfin-stat-export"');

    expect((await api('get', `/backups/${backup!.id}/download`)).status).toBe(400);
    expect((await api('get', `/backups/${backup!.id}/download?format=csv`)).status).toBe(400);
  });

  it('refuse un téléchargement inconnu ou d’un fichier supprimé', async () => {
    expect((await api('get', '/backups/jellyfin-stat-jellyfin_stat_test-20201124-120000/download?format=sql')).status).toBe(404);
    expect((await api('get', '/backups/abc/download?format=sql')).status).toBe(400);
    // Pas d'adresse « ../ » ici : les antivirus y voient une attaque et coupent la connexion (ECONNRESET).
    // Le refus d'un tel nom est vérifié sans réseau (test unitaire « noms des fichiers de sauvegarde »).
    await deps.scheduler.runOnce('backup');
    const [entry] = (await api('get', '/backups')).body.items as { id: string }[];
    await rm(path.join(directory, `${entry!.id}.sql.gz`));
    expect((await api('get', `/backups/${entry!.id}/download?format=sql`)).status).toBe(404);
    // Le JSONL reste listé et téléchargeable.
    const [left] = (await api('get', '/backups')).body.items as { sql: unknown; jsonl: unknown }[];
    expect(left).toMatchObject({ sql: null, jsonl: { fileName: `${entry!.id}.jsonl.gz` } });
    expect((await api('get', `/backups/${entry!.id}/download?format=jsonl`)).status).toBe(200);
  });

  it('modifie la fréquence et recalcule la prochaine sauvegarde', async () => {
    const response = await api('put', '/settings/backups').send({ frequency: 'weekly', retention: 8 });
    expect(response.status).toBe(200);
    expect(response.body.settings).toEqual({ frequency: 'weekly', retention: 8 });
    const job = (await api('get', '/backups')).body.job as { nextRunAt: string };
    // Mardi 24/11/2026 : prochain lundi, 3 h à Paris.
    expect(job.nextRunAt).toBe('2026-11-30T02:00:00.000Z');
    expect((await api('put', '/settings/backups').send({ retention: 0 })).status).toBe(400);
    expect((await api('put', '/settings/backups').send({ frequency: 'yearly' })).status).toBe(400);
    expect((await api('get', '/settings/backups')).body.settings).toEqual({ frequency: 'weekly', retention: 8 });
  });

  it('supprime une sauvegarde : ses deux fichiers', async () => {
    await deps.scheduler.runOnce('backup');
    const [backup] = (await api('get', '/backups')).body.items as { id: string }[];
    expect((await api('delete', `/backups/${backup!.id}`)).status).toBe(204);
    expect(readdirSync(directory)).toEqual([]);
    expect((await api('get', '/backups')).body.items).toEqual([]);
    expect((await db.selectFrom('backup_runs').selectAll().execute()).length).toBe(0);
    expect((await api('delete', `/backups/${backup!.id}`)).status).toBe(404);
    expect((await api('delete', '/backups/abc')).status).toBe(400);
  });

  it('exige une session', async () => {
    expect((await request(app).get('/api/v1/backups')).status).toBe(401);
    expect((await request(app).post('/api/v1/backups').set(CSRF)).status).toBe(401);
    expect((await request(app).delete('/api/v1/backups/jellyfin-stat-x-20261124-120000').set(CSRF)).status).toBe(401);
    expect((await request(app).post('/api/v1/backups/jellyfin-stat-x-20261124-120000/restore').set(CSRF).send({ confirm: 'x' })).status).toBe(401);
  });
});

/** Fichier SQL fabriqué, au nom d'une sauvegarde de l'application. */
async function writeSql(id: string, sql: string): Promise<void> {
  await writeFile(path.join(directory, `${id}.sql.gz`), gzipSync(sql));
}

describe('restauration depuis l’interface', () => {
  it('prend une sauvegarde de sécurité, restaure, ferme les sessions et reconstruit les statistiques', async () => {
    await deps.statsUpdater.rebuildAll();
    const before = await snapshot();
    await deps.scheduler.runOnce('backup');
    const [backup] = (await api('get', '/backups')).body.items as { id: string }[];

    // Dégâts après la sauvegarde.
    await truncate(db, ['stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions']);
    await db.updateTable('media_items').set({ name: 'Renommé' }).execute();
    clock = new Date(clock.getTime() + 60 * MINUTE);

    const wrong = await api('post', `/backups/${backup!.id}/restore`).send({ confirm: 'jellyfin_stat' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('RESTORE_CONFIRMATION_INVALID');
    expect((await api('post', '/backups/jellyfin-stat-jellyfin_stat_test-20201124-120000/restore').send({ confirm: 'jellyfin_stat_test' })).status).toBe(404);

    const started = await api('post', `/backups/${backup!.id}/restore`).send({ confirm: 'jellyfin_stat_test' });
    expect(started.status).toBe(202);
    // Maintenance : l'API répond 503, sauf la santé et l'état de la maintenance.
    const blocked = await api('get', '/backups');
    expect(blocked.status).toBe(503);
    expect(blocked.body.error.code).toBe('MAINTENANCE');
    expect((await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD })).status).toBe(503);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    expect((await request(app).get('/api/v1/maintenance')).body).toMatchObject({ active: true, restore: { state: 'running' } });
    await deps.restore.whenIdle();

    expect(await snapshot()).toBe(before);
    expect(await getPendingMigrations(db)).toEqual([]);
    const maintenance = (await request(app).get('/api/v1/maintenance')).body;
    expect(maintenance).toEqual({
      active: false,
      restore: {
        state: 'succeeded',
        step: null,
        backupCreatedAt: '2026-11-24T12:00:00.000Z',
        startedAt: '2026-11-24T13:00:00.000Z',
        finishedAt: '2026-11-24T13:00:00.000Z',
        rolledBack: false,
      },
    });
    // Sessions fermées : il faut se reconnecter.
    expect((await api('get', '/backups')).status).toBe(401);
    const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
    cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
    const list = (await api('get', '/backups')).body;
    expect(list.items.map((item: { id: string; beforeRestore: boolean }) => [item.id, item.beforeRestore])).toEqual([
      ['jellyfin-stat-jellyfin_stat_test-20261124-130000-avant-restauration', true],
      [backup!.id, false],
    ]);
    expect(list.restore).toMatchObject({ state: 'succeeded', error: null, safetyBackupId: 'jellyfin-stat-jellyfin_stat_test-20261124-130000-avant-restauration' });
    // La ligne « en cours » que la sauvegarde contenait d'elle-même ne passe pas pour un échec.
    expect(list.lastFailure).toBeNull();
    expect(await db.selectFrom('backup_runs').select('status').where('status', '!=', 'success').execute()).toEqual([]);
  });

  it('refuse un fichier qui n’est pas une sauvegarde de l’application, ou d’une version plus récente', async () => {
    await writeSql('jellyfin-stat-jellyfin_stat_test-20261124-100000', 'CREATE TABLE autre (id INT);\n');
    const foreign = await api('post', '/backups/jellyfin-stat-jellyfin_stat_test-20261124-100000/restore').send({ confirm: 'jellyfin_stat_test' });
    expect(foreign.status).toBe(409);
    expect(foreign.body.error).toMatchObject({ code: 'RESTORE_INCOMPATIBLE', key: 'restore.notJellyfinStat', message: 'This file does not contain a Jellyfin Stat backup.' });

    await writeSql('jellyfin-stat-jellyfin_stat_test-20261124-110000', "INSERT INTO `kysely_migration` VALUES ('0001-settings-and-auth','2026-11-23'),('9999-futur','2027-01-01');\n");
    const newer = await api('post', '/backups/jellyfin-stat-jellyfin_stat_test-20261124-110000/restore').send({ confirm: 'jellyfin_stat_test' });
    expect(newer.status).toBe(409);
    expect(newer.body.error).toMatchObject({ key: 'restore.newerVersion', params: { migrations: '9999-futur' } });
    expect(deps.restore.status()).toBeNull();
  });

  it('remet la base dans son état d’avant quand la restauration échoue', async () => {
    const before = await snapshot();
    // Efface les événements, puis échoue (clé en double) : la base serait à moitié restaurée.
    await writeSql(
      'jellyfin-stat-jellyfin_stat_test-20261124-100000',
      "DELETE FROM `playback_events`;\nINSERT INTO `kysely_migration` VALUES ('0001-settings-and-auth','2026-11-23');\n",
    );
    expect((await api('post', '/backups/jellyfin-stat-jellyfin_stat_test-20261124-100000/restore').send({ confirm: 'jellyfin_stat_test' })).status).toBe(202);
    await deps.restore.whenIdle();

    expect(await snapshot()).toBe(before);
    // Les sessions de la sauvegarde de sécurité sont celles d'avant : la session reste ouverte.
    const list = (await api('get', '/backups')).body;
    expect(list.restore).toMatchObject({ state: 'failed', step: 'rollback', rolledBack: true });
    expect(list.restore.error).toContain('Duplicate entry');
  });
});

describe('reprise de l’historique d’une autre installation (assistant de premier lancement)', () => {
  /** Nouvelle installation : base vide, nouveau compte connecté, sa propre connexion Jellyfin. */
  async function freshInstallation(): Promise<void> {
    await truncate(db, TABLES);
    await db.insertInto('app_settings').values({ key: 'jellyfin.connection', value: JSON.stringify({ url: 'http://nouveau/jellyfin' }) }).execute();
    await deps.syncRepository.ensureJob('backup', 24 * 60, 3);
    await ensureTestAccount(db, 'nouveau', 'nouveau-mot-de-passe-123');
    const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'nouveau', password: 'nouveau-mot-de-passe-123' });
    cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
  }

  /** Sauvegarde SQL de l'ancienne installation (fichier téléchargé), puis dossier vidé. */
  async function oldInstallationBackup(): Promise<Buffer> {
    await db.insertInto('app_settings').values({ key: 'jellyfin.connection', value: JSON.stringify({ url: 'http://ancien/jellyfin' }) }).execute();
    await deps.scheduler.runOnce('backup');
    const [backup] = (await api('get', '/backups')).body.items as { id: string }[];
    const download = await api('get', `/backups/${backup!.id}/download?format=sql`).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
    await deps.backups.remove(backup!.id);
    return download.body as Buffer;
  }

  const send = (body: Buffer) => api('post', '/setup/history-import').set('Content-Type', 'application/octet-stream').send(body);

  it('charge les lectures de l’ancienne installation, garde le compte, la session et la connexion Jellyfin de la nouvelle', async () => {
    const file = await oldInstallationBackup();
    const oldSessions = await db.selectFrom('playback_sessions').select(['uid']).orderBy('uid').execute();
    clock = new Date(clock.getTime() + 60 * MINUTE);
    await freshInstallation();
    await db.insertInto('app_settings').values({ key: 'setup.historyImport', value: JSON.stringify('pending') }).execute();
    expect((await request(app).get('/api/v1/setup/status')).body).toMatchObject({ accountCreated: true, historyImportPending: true });

    // Fichier non compressé (.sql) : accepté aussi.
    const started = await send(gunzipSync(file));
    expect(started.status).toBe(202);
    await deps.restore.whenIdle();

    expect(await db.selectFrom('playback_sessions').select(['uid']).orderBy('uid').execute()).toEqual(oldSessions);
    expect((await db.selectFrom('media_items').select('name').executeTakeFirst())?.name).toBe('Film « accentué » été');
    expect(await db.selectFrom('app_account').select('username').execute()).toEqual([{ username: 'nouveau' }]);
    const settings = Object.fromEntries((await db.selectFrom('app_settings').select(['key', 'value']).execute()).map((row) => [row.key, JSON.parse(row.value)]));
    expect(settings['jellyfin.connection']).toEqual({ url: 'http://nouveau/jellyfin' });
    expect(settings['stats']).toMatchObject({ minPlaySeconds: 30 });
    expect(settings['setup.historyImport']).toBeUndefined();
    expect(await db.selectFrom('stat_watches').select('id').execute()).toHaveLength(2);

    // Toujours connecté : la session de la nouvelle installation a été gardée.
    const status = await api('get', '/setup/history-import');
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ pending: false, restore: { state: 'succeeded', error: null } });
    expect((await request(app).get('/api/v1/setup/status')).body.historyImportPending).toBe(false);
    // Le fichier rejoint la liste des sauvegardes, marqué « importée » (avec la sauvegarde de sécurité).
    const items = (await api('get', '/backups')).body.items as { id: string; imported: boolean; beforeRestore: boolean }[];
    expect(items.map((item) => [item.id, item.imported, item.beforeRestore])).toEqual([
      ['jellyfin-stat-jellyfin_stat_test-20261124-130000-avant-restauration', false, true],
      ['jellyfin-stat-jellyfin_stat_test-20261124-130000-importee', true, false],
    ]);
    // Une seule reprise : l'étape n'est plus proposée.
    expect((await send(file)).status).toBe(409);
  });

  it('refuse hors du premier lancement ou un fichier étranger, sans rien garder ; « Passer » retire l’étape', async () => {
    const foreign = Buffer.from('CREATE TABLE autre (id INT);\n');
    const refused = await send(foreign);
    expect(refused.status).toBe(409);
    expect(refused.body.error.key).toBe('historyImport.firstLaunchOnly');

    await db.insertInto('app_settings').values({ key: 'setup.historyImport', value: JSON.stringify('pending') }).execute();
    const incompatible = await send(foreign);
    expect(incompatible.status).toBe(409);
    expect(incompatible.body.error.code).toBe('RESTORE_INCOMPATIBLE');
    expect((await api('post', '/setup/history-import').set('Content-Type', 'application/octet-stream').send(Buffer.alloc(0))).status).toBe(400);
    expect(await deps.backups.list()).toEqual([]);
    expect(deps.restore.status()).toBeNull();

    expect((await api('post', '/setup/history-import/skip')).status).toBe(204);
    expect((await api('get', '/setup/history-import')).body).toEqual({ pending: false, restore: null });
    expect((await request(app).post('/api/v1/setup/history-import/skip').set(CSRF)).status).toBe(401);
  });
});

describe('outil absent', () => {
  it('enregistre l’échec avec un message clair et ne laisse aucun fichier', async () => {
    build({ BACKUP_DUMP_COMMAND: 'outil-mariadb-inexistant' });
    const result = await deps.scheduler.runOnce('backup');
    expect(result.status).toBe('failed');
    expect(result.error).toContain('tool not found');
    expect(readdirSync(directory)).toEqual([]);
    expect(await deps.backups.list()).toEqual([]);
    const list = (await api('get', '/backups')).body;
    expect(list.items).toEqual([]);
    expect(list.lastFailure.error).toContain('tool not found');
    expect(existsSync(directory)).toBe(true);
  });
});
