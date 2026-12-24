import type { Express } from 'express';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { displayName } from '../../../src/services/imports/import-service.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Phase 21b : import Jellystat depuis l'interface. Export FICTIF (test/fixtures/jellystat/sample.jsonl,
 * le même que pour l'import en ligne de commande) : envoi compressé, simulation automatique, import réel.
 */

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/jellystat/sample.jsonl');
const PASSWORD = 'secours-tres-long-123';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };
const TABLES = [
  'stat_watch_sessions', 'stat_watches', 'import_issues', 'import_runs', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'devices', 'users', 'libraries', 'auth_sessions',
];

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
let directory: string;
let deps: AppDependencies;
let app: Express;
let cookie: string;

beforeEach(async () => {
  await truncate(db, TABLES);
  directory = await mkdtemp(path.join(tmpdir(), 'jfs-imports-'));
  const config = loadTestConfig({ IMPORT_DIR: directory });
  deps = buildDependencies(config, logger, db, { now: () => new Date('2026-11-24T10:00:00.000Z') });
  app = createApp(deps);
  await ensureTestAccount(db, 'secours', PASSWORD);
  const login = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: PASSWORD });
  cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
});

afterAll(() => db.destroy());

const upload = (body: Buffer, type = 'application/gzip', name = encodeURIComponent('export « été ».jsonl')) =>
  request(app).post('/api/v1/imports').set(CSRF).set('Cookie', cookie).set('Content-Type', type).set('X-File-Name', name).send(body);
const list = async () => (await request(app).get('/api/v1/imports').set('Cookie', cookie)).body as {
  items: { id: number; mode: string; status: string; fileName: string; canApply: boolean; report: { linesRead: number } | null }[];
  current: unknown;
};
const sessions = async () => Number((await db.selectFrom('playback_sessions').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);
const watches = async () => Number((await db.selectFrom('stat_watches').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);

describe('import Jellystat depuis l’interface', () => {
  it('reçoit l’export compressé, simule, puis importe à la demande', async () => {
    const response = await upload(gzipSync(readFileSync(FIXTURE)));
    expect(response.status).toBe(202);
    expect(response.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    await deps.imports.whenIdle();

    // Simulation : rapport complet, rien d'enregistré, import réel possible.
    let state = await list();
    expect(state.current).toBeNull();
    expect(state.items[0]).toMatchObject({ mode: 'dry_run', status: 'success', fileName: 'export « été ».jsonl', canApply: true });
    expect(state.items[0]!.report?.linesRead).toBe(36);
    expect(await sessions()).toBe(0);
    expect(await watches()).toBe(0);
    // Nom d'origine et nombre de lignes, comptés à la réception (avancement de l'import).
    expect(JSON.parse(readFileSync(path.join(directory, `${response.body.sha256}.json`), 'utf8'))).toEqual({ name: 'export « été ».jsonl', lines: 36 });

    const apply = await request(app).post(`/api/v1/imports/${state.items[0]!.id}/apply`).set(CSRF).set('Cookie', cookie);
    expect(apply.status).toBe(202);
    await deps.imports.whenIdle();

    state = await list();
    expect(state.items[0]).toMatchObject({ mode: 'apply', status: 'success', canApply: false });
    expect(await sessions()).toBeGreaterThan(0);
    // Statistiques à jour dès la fin de l'import (l'actualisation périodique ne tourne pas ici).
    expect(await watches()).toBeGreaterThan(0);
    // Fichier supprimé après l'import réel : la simulation ne peut plus être importée.
    expect(readdirSync(directory)).toEqual([]);
    expect(state.items[1]).toMatchObject({ mode: 'dry_run', canApply: false });
    expect((await request(app).post(`/api/v1/imports/${state.items[1]!.id}/apply`).set(CSRF).set('Cookie', cookie)).status).toBe(400);
  });

  it('accepte aussi un export non compressé, et reconnaît un fichier déjà importé', async () => {
    const plain = readFileSync(FIXTURE);
    expect((await upload(plain, 'application/x-ndjson')).status).toBe(202);
    await deps.imports.whenIdle();
    await request(app).post(`/api/v1/imports/${(await list()).items[0]!.id}/apply`).set(CSRF).set('Cookie', cookie);
    await deps.imports.whenIdle();
    const imported = await sessions();

    // Même contenu, envoyé compressé : même empreinte, aucun doublon.
    expect((await upload(gzipSync(plain))).status).toBe(202);
    await deps.imports.whenIdle();
    const [again] = (await list()).items as unknown as { report: { file: { previousApplies: number } } }[];
    expect(again!.report.file.previousApplies).toBe(1);
    await request(app).post(`/api/v1/imports/${(await list()).items[0]!.id}/apply`).set(CSRF).set('Cookie', cookie);
    await deps.imports.whenIdle();
    expect(await sessions()).toBe(imported);
  });

  it('supprime un import de la liste, sans toucher aux lectures importées', async () => {
    const response = await upload(gzipSync(readFileSync(FIXTURE)));
    await deps.imports.whenIdle();
    const [dryRun] = (await list()).items;
    // Simulation dont le fichier attend l'import réel : le fichier part avec elle.
    expect((await request(app).delete(`/api/v1/imports/${dryRun!.id}`).set(CSRF).set('Cookie', cookie)).status).toBe(204);
    expect((await list()).items).toEqual([]);
    expect(readdirSync(directory)).toEqual([]);
    expect(existsSync(path.join(directory, `${response.body.sha256}.jsonl`))).toBe(false);

    // Import réel puis suppression de ses deux lignes : les lectures restent.
    await upload(gzipSync(readFileSync(FIXTURE)));
    await deps.imports.whenIdle();
    await request(app).post(`/api/v1/imports/${(await list()).items[0]!.id}/apply`).set(CSRF).set('Cookie', cookie);
    await deps.imports.whenIdle();
    const imported = await sessions();
    for (const item of (await list()).items) {
      expect((await request(app).delete(`/api/v1/imports/${item.id}`).set(CSRF).set('Cookie', cookie)).status).toBe(204);
    }
    expect((await list()).items).toEqual([]);
    expect(await sessions()).toBe(imported);
    expect((await request(app).delete('/api/v1/imports/999999').set(CSRF).set('Cookie', cookie)).status).toBe(404);
  });

  it('garde le fichier tant qu’une autre simulation s’y rapporte, et refuse une suppression pendant un import', async () => {
    const body = gzipSync(readFileSync(FIXTURE));
    const { sha256 } = (await upload(body)).body as { sha256: string };
    await deps.imports.whenIdle();
    await upload(body);
    const busy = await request(app).delete(`/api/v1/imports/${(await list()).items.at(-1)!.id}`).set(CSRF).set('Cookie', cookie);
    expect(busy.status).toBe(409);
    await deps.imports.whenIdle();
    const [latest, oldest] = (await list()).items;
    expect((await request(app).delete(`/api/v1/imports/${oldest!.id}`).set(CSRF).set('Cookie', cookie)).status).toBe(204);
    expect(existsSync(path.join(directory, `${sha256}.jsonl`))).toBe(true);
    expect((await list()).items[0]).toMatchObject({ id: latest!.id, canApply: true });
  });

  it('refuse un deuxième envoi pendant un import', async () => {
    const body = gzipSync(readFileSync(FIXTURE));
    const first = await upload(body);
    expect(first.status).toBe(202);
    // L'import en cours donne l'empreinte du fichier : l'interface s'y rattache après un rafraîchissement.
    expect(deps.imports.status()).toMatchObject({ mode: 'dry_run', sha256: first.body.sha256 });
    const second = await upload(body);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CONFLICT');
    await deps.imports.whenIdle();
  });

  it('refuse un type inconnu, un gzip abîmé et un fichier vide, sans rien laisser sur le disque', async () => {
    expect((await upload(Buffer.from('{}'), 'image/png')).status).toBe(400);
    const broken = await upload(Buffer.from('ceci n’est pas du gzip'));
    expect(broken.status).toBe(400);
    expect(broken.body.error.key).toBe('imports.unreadable');
    expect((await upload(Buffer.alloc(0), 'application/x-ndjson')).status).toBe(400);
    expect(readdirSync(directory)).toEqual([]);
    expect((await list()).items).toEqual([]);
  });

  it('exige une session et l’en-tête anti-CSRF', async () => {
    const body = gzipSync(readFileSync(FIXTURE));
    expect((await request(app).post('/api/v1/imports').set(CSRF).set('Content-Type', 'application/gzip').send(body)).status).toBe(401);
    expect((await request(app).post('/api/v1/imports').set('Cookie', cookie).set('Content-Type', 'application/gzip').send(body)).status).toBe(403);
  });
});

describe('fichiers reçus jamais importés', () => {
  it('sont supprimés après 7 jours, au prochain envoi', async () => {
    const stale = path.join(directory, `${'b'.repeat(64)}.jsonl`);
    const recent = path.join(directory, `${'c'.repeat(64)}.jsonl`);
    const other = path.join(directory, 'note-personnelle.txt');
    for (const file of [stale, recent, other]) await writeFile(file, 'x');
    const old = new Date('2026-11-16T09:00:00.000Z');
    await utimes(stale, old, old);
    await utimes(other, old, old);
    await utimes(recent, new Date('2026-11-23T10:00:00.000Z'), new Date('2026-11-23T10:00:00.000Z'));
    expect((await upload(gzipSync(readFileSync(FIXTURE)))).status).toBe(202);
    await deps.imports.whenIdle();
    const files = readdirSync(directory);
    expect(files).not.toContain(path.basename(stale));
    expect(files).toContain(path.basename(recent));
    // Seuls les fichiers de l'application sont concernés.
    expect(files).toContain('note-personnelle.txt');
  });
});

describe('nom affiché', () => {
  it('ne garde que le nom du fichier, sans chemin ni caractère de contrôle', () => {
    expect(displayName(encodeURIComponent('C:\\Users\\moi\\export.jsonl'))).toBe('export.jsonl');
    expect(displayName('../../etc/passwd')).toBe('passwd');
    expect(displayName(`a${String.fromCharCode(7)}b.jsonl`)).toBe('ab.jsonl');
    expect(displayName(undefined)).toBe('export-jellystat.jsonl');
    expect(displayName('%E9%')).toBe('%E9%');
  });
});
