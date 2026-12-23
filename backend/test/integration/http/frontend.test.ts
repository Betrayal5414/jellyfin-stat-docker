import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { createTestDatabase } from '../support/database.js';
import { loadTestConfig } from '../support/test-env.js';

/** Interface Angular compilée servie par Express en production (`FRONTEND_DIR`, phase 25). */

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
let app: Express;

beforeAll(async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'jfs-front-'));
  await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>Jellyfin Stat</title>');
  await writeFile(path.join(dir, 'main-4NRT4FTB.js'), 'console.log(1)');
  await writeFile(path.join(dir, 'favicon.ico'), 'ico');
  app = createApp(buildDependencies(loadTestConfig({ BASE_PATH: '/jellyfin-stat', FRONTEND_DIR: dir }), logger, db));
});
afterAll(() => db.destroy());

describe('interface compilée servie par le backend', () => {
  it('redirige le préfixe sans barre finale, puis sert index.html sans cache', async () => {
    const redirect = await request(app).get('/jellyfin-stat');
    expect(redirect.status).toBe(301);
    expect(redirect.headers['location']).toBe('/jellyfin-stat/');

    const home = await request(app).get('/jellyfin-stat/');
    expect(home.status).toBe(200);
    expect(home.text).toContain('<title>Jellyfin Stat</title>');
    expect(home.headers['cache-control']).toBe('no-cache');
    expect(home.headers['x-frame-options']).toBe('DENY');
  });

  it('renvoie index.html pour les adresses du routeur d’Angular', async () => {
    const page = await request(app).get('/jellyfin-stat/historique/12');
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toMatch(/^text\/html/);
    expect(page.text).toContain('Jellyfin Stat');
  });

  it('garde un an les fichiers à empreinte, une heure les autres', async () => {
    const script = await request(app).get('/jellyfin-stat/main-4NRT4FTB.js');
    expect(script.status).toBe(200);
    expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect((await request(app).get('/jellyfin-stat/favicon.ico')).headers['cache-control']).toBe('public, max-age=3600');
  });

  it('ne touche pas à l’API : réponses JSON, jamais la page de l’interface', async () => {
    const health = await request(app).get('/jellyfin-stat/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers['content-type']).toMatch(/json/);
    // Adresse inconnue de l'API, sans session : refus JSON de l'API, pas index.html.
    const unknown = await request(app).get('/jellyfin-stat/api/v1/inconnue');
    expect(unknown.status).toBe(401);
    expect(unknown.headers['content-type']).toMatch(/json/);
    expect((await request(app).get('/ailleurs')).status).toBe(404);
  });

  it('sans interface compilée dans le dossier, ne sert que l’API', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'jfs-front-vide-'));
    const apiOnly = createApp(buildDependencies(loadTestConfig({ BASE_PATH: '/jellyfin-stat', FRONTEND_DIR: empty }), logger, db));
    expect((await request(apiOnly).get('/jellyfin-stat/')).status).toBe(404);
    expect((await request(apiOnly).get('/jellyfin-stat/api/v1/health')).status).toBe(200);
  });
});
