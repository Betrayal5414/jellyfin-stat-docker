import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { FAKE_JELLYFIN_API_KEY, FakeJellyfin } from '../support/fake-jellyfin.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

const jellyfin = new FakeJellyfin([
  { name: 'admin', password: 'mot-de-passe-admin', id: 'aaaaaaaabbbbccccdddd000000000001', isAdministrator: true },
  { name: 'spectateur', password: 'x', id: 'aaaaaaaabbbbccccdddd000000000002', isAdministrator: false },
]);
const LOCAL_PASSWORD = 'secours-tres-long-123';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };
const db = createTestDatabase();

let logs: string[];
let deps: AppDependencies;
let app: Express;
let cookie: string;

function build(overrides: Record<string, string> = {}): void {
  const config = loadTestConfig({ DATA_SOURCE: 'jellyfin', ...overrides });
  const logger = createLogger({ level: 'info', appEnv: 'test' }, { write: (line: string) => void logs.push(line) });
  deps = buildDependencies(config, logger, db, { jellyfinHttpOptions: { retries: 0, timeoutMs: 2000 } });
  app = createApp(deps);
}

async function loginAsLocalAdmin(): Promise<string> {
  await ensureTestAccount(db, 'secours', LOCAL_PASSWORD);
  const response = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: LOCAL_PASSWORD });
  const header = response.headers['set-cookie'] as unknown as string[];
  return header[0]?.split(';')[0] ?? '';
}

const put = (body: unknown) => request(app).put('/api/v1/settings/jellyfin').set(CSRF).set('Cookie', cookie).send(body as object);
const test = (body?: unknown) =>
  request(app).post('/api/v1/settings/jellyfin/test').set(CSRF).set('Cookie', cookie).send((body ?? {}) as object);

beforeAll(async () => {
  await jellyfin.start();
});

afterAll(async () => {
  await jellyfin.stop();
  await db.destroy();
});

beforeEach(async () => {
  await truncate(db, ['auth_sessions', 'app_settings']);
  jellyfin.reset();
  logs = [];
  build();
  cookie = await loginAsLocalAdmin();
});

describe('paramètres de connexion Jellyfin', () => {
  it('exigent une session', async () => {
    expect((await request(app).get('/api/v1/settings/jellyfin')).status).toBe(401);
    expect((await request(app).put('/api/v1/settings/jellyfin').set(CSRF).send({})).status).toBe(401);
  });

  it("indiquent l'absence de configuration au départ", async () => {
    const response = await request(app).get('/api/v1/settings/jellyfin').set('Cookie', cookie);
    expect(response.body).toEqual({ url: null, hasApiKey: false, source: 'none', updatedAt: null });
  });

  it('enregistrent la connexion sans jamais renvoyer, stocker en clair ni journaliser la clé API', async () => {
    const response = await put({ url: `${jellyfin.url}/`, apiKey: FAKE_JELLYFIN_API_KEY });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ url: jellyfin.url, hasApiKey: true, source: 'database' });
    expect(JSON.stringify(response.body)).not.toContain(FAKE_JELLYFIN_API_KEY);

    const row = await db.selectFrom('app_settings').select('value').where('key', '=', 'jellyfin.connection').executeTakeFirstOrThrow();
    expect(row.value).not.toContain(FAKE_JELLYFIN_API_KEY);
    expect(JSON.parse(row.value).apiKeyEncrypted).toMatch(/^v1:/);

    await test();
    expect(logs.join('')).not.toContain(FAKE_JELLYFIN_API_KEY);
  });

  it('valident les entrées et la protection CSRF', async () => {
    expect((await put({ url: 'ftp://serveur', apiKey: FAKE_JELLYFIN_API_KEY })).body.error.code).toBe('VALIDATION_ERROR');
    expect((await put({ url: jellyfin.url, apiKey: 'courte' })).body.error.code).toBe('VALIDATION_ERROR');
    const missingKey = await put({ url: jellyfin.url });
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error.code).toBe('JELLYFIN_API_KEY_MISSING');

    const noCsrf = await request(app).put('/api/v1/settings/jellyfin').set('Cookie', cookie).send({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY });
    expect(noCsrf.status).toBe(403);
  });

  it("conservent la clé existante quand seule l'URL est modifiée", async () => {
    await put({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY });
    expect((await put({ url: jellyfin.url })).status).toBe(200);
    expect((await test()).body.ok).toBe(true);
  });
});

describe('test de connexion Jellyfin', () => {
  it('teste la configuration enregistrée : version, capacités, nombre d utilisateurs', async () => {
    await put({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY });
    const response = await test();
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ok: true,
      server: { id: '9a99873fede54d4fbb1d1bd53dae96e5', version: '12.4.0' },
      userCount: 2,
      capabilities: { supported: true, sessionsWebSocket: true },
      warnings: [],
    });
  });

  it('teste des valeurs saisies avant de les enregistrer', async () => {
    expect((await test({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY })).body.ok).toBe(true);
    expect(await db.selectFrom('app_settings').selectAll().execute()).toHaveLength(0);
  });

  it('distingue clé refusée, serveur injoignable et adresse qui n est pas un Jellyfin', async () => {
    expect((await test({ url: jellyfin.url, apiKey: 'mauvaise-cle-0123456789' })).body.error.code).toBe('JELLYFIN_INVALID_API_KEY');
    expect((await test({ url: 'http://127.0.0.1:9/jellyfin', apiKey: FAKE_JELLYFIN_API_KEY })).body.error.code).toBe('JELLYFIN_UNAVAILABLE');
    expect((await test({ url: jellyfin.url.replace('/jellyfin', '/autre'), apiKey: FAKE_JELLYFIN_API_KEY })).body.error.code).toBe(
      'JELLYFIN_UNEXPECTED_RESPONSE',
    );
  });

  it('signale une absence de configuration', async () => {
    expect((await test()).body).toEqual({ ok: false, error: { code: 'JELLYFIN_NOT_CONFIGURED', message: expect.any(String) } });
  });
});

describe('intégration avec le reste du backend', () => {
  it('la connexion à l’application ne dépend pas de Jellyfin (aucune requête envoyée)', async () => {
    await ensureTestAccount(db, 'secours', LOCAL_PASSWORD);
    const response = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'secours', password: LOCAL_PASSWORD });
    expect(response.status).toBe(200);
    expect(jellyfin.requests).toHaveLength(0);
  });

  it('la source de données active suit la configuration enregistrée (Jellyfin) ou le mode démo', async () => {
    await put({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY });
    const users = await (await deps.getMediaServer()).getUsers();
    expect(users.map((u) => u.name)).toEqual(['admin', 'spectateur']);

    build({ DATA_SOURCE: 'demo', APP_ENV: 'test' });
    const demo = await deps.getMediaServer();
    expect((await demo.getServerInfo()).serverName).toBe('Serveur de démonstration');
  });
});
