import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import { sha256Hex } from '../../../src/lib/hash.js';
import { createLogger } from '../../../src/lib/logger.js';
import { verifyPassword } from '../../../src/lib/password.js';
import { LoginThrottle } from '../../../src/services/auth/login-throttle.js';
import { ensureTestAccount } from '../support/account.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { loadTestConfig } from '../support/test-env.js';

const SETUP_CODE = 'ABCD-EFGH-JKLM';
const PASSWORD = 'mot-de-passe-tres-long';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };

const db = createTestDatabase();
let clock: Date;
let logs: string[];
let deps: AppDependencies;

function buildApp(
  options: { basePath?: string; maxFailuresPerIp?: number; dataSource?: 'jellyfin' | 'demo'; trustProxy?: string } = {},
): Express {
  const config = loadTestConfig({
    BASE_PATH: options.basePath ?? '',
    SESSION_TTL_HOURS: '1',
    DATA_SOURCE: options.dataSource ?? 'jellyfin',
    ...(options.trustProxy ? { TRUST_PROXY: options.trustProxy } : {}),
  });
  const logger = createLogger({ level: 'info', appEnv: 'test' }, { write: (line: string) => void logs.push(line) });
  deps = buildDependencies(config, logger, db, {
    now: () => clock,
    setupCode: SETUP_CODE,
    throttle: new LoginThrottle(
      { windowMs: 60_000, maxFailuresPerIp: options.maxFailuresPerIp ?? 100, maxFailuresGlobal: 1000 },
      () => clock.getTime(),
    ),
  });
  return createApp(deps);
}

function login(app: Express, username: string, password: string) {
  return request(app).post('/api/v1/auth/login').set(CSRF).send({ username, password });
}

function createAccount(app: Express, body: Record<string, unknown>) {
  return request(app).post('/api/v1/setup/account').set(CSRF).send(body);
}

function sessionCookieOf(response: request.Response): string {
  const header = response.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((c) => c.startsWith('jfs_session='));
  if (!cookie) throw new Error('Aucun cookie de session dans la réponse');
  return cookie;
}

function cookiePair(cookie: string): string {
  return cookie.split(';')[0] ?? '';
}

afterAll(() => db.destroy());

beforeEach(async () => {
  await truncate(db, ['auth_sessions', 'app_settings', 'app_account']);
  clock = new Date('2026-11-23T12:00:00.000Z');
  logs = [];
});

describe('routes publiques et protection', () => {
  it('expose /health sans session, avec les en-têtes de sécurité', async () => {
    const response = await request(buildApp()).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('refuse toute autre route sans session (401), y compris une route inconnue', async () => {
    const app = buildApp();
    for (const path of ['/api/v1/system/info', '/api/v1/auth/me', '/api/v1/inconnue']) {
      const response = await request(app).get(path);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
    expect((await request(app).put('/api/v1/auth/password').set(CSRF).send({})).status).toBe(401);
  });

  it("exige l'en-tête anti-CSRF sur les requêtes qui modifient des données", async () => {
    const app = buildApp();
    const response = await request(app).post('/api/v1/auth/login').send({ username: 'admin', password: PASSWORD });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CSRF_HEADER_MISSING');
    const setup = await request(app).post('/api/v1/setup/account').send({ setupCode: SETUP_CODE, username: 'admin', password: PASSWORD });
    expect(setup.body.error.code).toBe('CSRF_HEADER_MISSING');
  });

  it('valide le corps de la requête', async () => {
    const app = buildApp();
    const invalid = await login(app, '', '');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const malformed = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF)
      .set('Content-Type', 'application/json')
      .send('{pas du json');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('INVALID_JSON');
  });
});

describe('premier lancement', () => {
  it("indique qu'aucun compte n'existe et écrit le code de configuration dans les journaux", async () => {
    const app = buildApp();
    await deps.setup.initialize();
    expect(logs.join('')).toContain('ABCD-EFGH-JKLM');

    const status = await request(app).get('/api/v1/setup/status');
    expect(status.status).toBe(200);
    expect(status.body).toEqual({ accountCreated: false, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });

    const demo = await request(buildApp({ dataSource: 'demo' })).get('/api/v1/setup/status');
    expect(demo.body.jellyfinRequired).toBe(false);
  });

  it('refuse la connexion tant que le compte n’existe pas (409)', async () => {
    const response = await login(buildApp(), 'admin', PASSWORD);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('SETUP_REQUIRED');
  });

  it('crée le compte avec le bon code, ouvre une session et ne stocke que l’empreinte du mot de passe', async () => {
    const app = buildApp();
    // Le code se saisit sans tenir compte de la casse, des espaces ni des tirets.
    const response = await createAccount(app, { setupCode: ' abcd efgh jklm ', username: '  Alice ', password: PASSWORD });
    expect(response.status).toBe(201);
    expect(response.body.user).toEqual({ id: 'account', name: 'Alice' });
    expect(response.body.expiresAt).toBe('2026-11-23T13:00:00.000Z');

    const row = await db.selectFrom('app_account').selectAll().executeTakeFirstOrThrow();
    expect(row.username).toBe('Alice');
    expect(row.password_hash).not.toContain(PASSWORD);
    expect(await verifyPassword(PASSWORD, row.password_hash)).toBe(true);
    expect(logs.join('')).not.toContain(PASSWORD);

    const cookie = cookiePair(sessionCookieOf(response));
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.body.user).toEqual({ id: 'account', name: 'Alice' });
    // Compte créé : la reprise de l'historique d'une autre installation est proposée (dernière étape).
    expect((await request(app).get('/api/v1/setup/status')).body).toMatchObject({ accountCreated: true, historyImportPending: true });
  });

  it('refuse un code incorrect, puis toute nouvelle création une fois le compte créé', async () => {
    const app = buildApp();
    const wrong = await createAccount(app, { setupCode: 'AAAA-BBBB-CCCC', username: 'admin', password: PASSWORD });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('SETUP_CODE_INVALID');
    expect(await db.selectFrom('app_account').selectAll().execute()).toHaveLength(0);

    expect((await createAccount(app, { setupCode: SETUP_CODE, username: 'admin', password: PASSWORD })).status).toBe(201);
    const again = await createAccount(app, { setupCode: SETUP_CODE, username: 'pirate', password: 'autre-mot-de-passe' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('SETUP_ALREADY_DONE');
    expect((await db.selectFrom('app_account').select('username').executeTakeFirstOrThrow()).username).toBe('admin');
  });

  it("n'accepte qu'une seule création quand deux demandes arrivent en même temps", async () => {
    const app = buildApp();
    const responses = await Promise.all([
      createAccount(app, { setupCode: SETUP_CODE, username: 'premier', password: PASSWORD }),
      createAccount(app, { setupCode: SETUP_CODE, username: 'second', password: PASSWORD }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.selectFrom('app_account').selectAll().execute()).toHaveLength(1);
  });

  it('exige un mot de passe de 12 caractères et un nom valide', async () => {
    const app = buildApp();
    expect((await createAccount(app, { setupCode: SETUP_CODE, username: 'admin', password: 'court' })).body.error.code).toBe('VALIDATION_ERROR');
    expect((await createAccount(app, { setupCode: SETUP_CODE, username: '<script>', password: PASSWORD })).body.error.code).toBe('VALIDATION_ERROR');
  });

  it('limite les essais de code', async () => {
    const app = buildApp({ maxFailuresPerIp: 2 });
    for (let i = 0; i < 2; i += 1) {
      expect((await createAccount(app, { setupCode: 'XXXX-XXXX-XXXX', username: 'admin', password: PASSWORD })).status).toBe(403);
    }
    const blocked = await createAccount(app, { setupCode: SETUP_CODE, username: 'admin', password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });
});

describe('connexion avec le compte de l’application', () => {
  beforeEach(() => ensureTestAccount(db, 'Alice', PASSWORD));

  it('connecte le compte (nom insensible à la casse) et ne stocke que l’empreinte du jeton', async () => {
    const app = buildApp();
    const response = await login(app, 'alice', PASSWORD);
    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({ id: 'account', name: 'Alice' });

    const cookie = sessionCookieOf(response);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=3600/);
    expect(cookie).not.toMatch(/Secure/); // uniquement en production (HTTPS)

    const token = decodeURIComponent(cookiePair(cookie).split('=')[1] ?? '');
    const stored = await db.selectFrom('auth_sessions').selectAll().executeTakeFirstOrThrow();
    expect(stored.token_hash).toBe(sha256Hex(token));
    expect(stored.auth_source).toBe('local');
  });

  it('donne accès aux routes protégées avec le cookie de session', async () => {
    const app = buildApp();
    const cookie = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));
    const info = await request(app).get('/api/v1/system/info').set('Cookie', cookie);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ environment: 'test', database: { reachable: true } });
    const unknown = await request(app).get('/api/v1/inconnue').set('Cookie', cookie);
    expect(unknown.status).toBe(404);
  });

  it('refuse un mauvais mot de passe ou un mauvais nom avec la même erreur', async () => {
    const app = buildApp();
    for (const [username, password] of [['Alice', 'faux'], ['inconnu', PASSWORD]] as const) {
      const response = await login(app, username, password);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });
});

describe('changement de mot de passe', () => {
  beforeEach(() => ensureTestAccount(db, 'Alice', PASSWORD));

  it('exige le mot de passe actuel, garde la session en cours et ferme les autres', async () => {
    const app = buildApp();
    const current = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));
    const other = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));
    const change = (body: object) => request(app).put('/api/v1/auth/password').set(CSRF).set('Cookie', current).send(body);

    const wrong = await change({ currentPassword: 'faux', newPassword: 'nouveau-mot-de-passe' });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect((await change({ currentPassword: PASSWORD, newPassword: 'court' })).body.error.code).toBe('VALIDATION_ERROR');

    expect((await change({ currentPassword: PASSWORD, newPassword: 'nouveau-mot-de-passe' })).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', current)).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', other)).status).toBe(401);
    expect((await login(app, 'Alice', PASSWORD)).status).toBe(401);
    expect((await login(app, 'Alice', 'nouveau-mot-de-passe')).status).toBe(200);
  });
});

describe('mot de passe oublié', () => {
  function resetPassword(app: Express, phrase: string, newPassword = 'nouveau-mot-de-passe') {
    return request(app).post('/api/v1/auth/password-reset').set(CSRF).send({ phrase, newPassword });
  }

  /** Crée le compte par l'assistant : renvoie le cookie de session et la phrase de secours. */
  async function setupAccount(app: Express): Promise<{ cookie: string; words: string[] }> {
    const response = await createAccount(app, { setupCode: SETUP_CODE, username: 'Alice', password: PASSWORD });
    expect(response.status).toBe(201);
    return { cookie: cookiePair(sessionCookieOf(response)), words: response.body.recoveryPhrase as string[] };
  }

  it('donne une phrase de 12 mots à la création du compte et ne stocke que son empreinte', async () => {
    const app = buildApp();
    const { cookie, words } = await setupAccount(app);
    expect(words).toHaveLength(12);
    for (const word of words) expect(word).toMatch(/^[a-zéè]{5,8}$/);

    const row = await db.selectFrom('app_account').select(['recovery_phrase_hash', 'recovery_phrase_created_at']).executeTakeFirstOrThrow();
    expect(row.recovery_phrase_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.recovery_phrase_created_at?.toISOString()).toBe('2026-11-23T12:00:00.000Z');
    expect(logs.join('')).not.toContain(words.join(' '));

    const status = await request(app).get('/api/v1/auth/recovery-phrase').set('Cookie', cookie);
    expect(status.body).toEqual({ configured: true, createdAt: '2026-11-23T12:00:00.000Z' });
  });

  it('vérifie la phrase d’abord (première étape), sans rien changer', async () => {
    const app = buildApp();
    const { cookie, words } = await setupAccount(app);
    const verify = (phrase: string) => request(app).post('/api/v1/auth/password-reset/verify').set(CSRF).send({ phrase });
    expect((await verify(words.join(' ').toUpperCase())).status).toBe(204);
    const wrong = await verify([...words.slice(1), words[0]].join(' '));
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('RECOVERY_PHRASE_INVALID');
    // Rien n'a changé : session et mot de passe toujours valables.
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(200);
    expect((await login(app, 'Alice', PASSWORD)).status).toBe(200);
  });

  it('réinitialise avec la phrase (saisie tolérante), ferme les sessions, connecte, et la phrase reste valable', async () => {
    const app = buildApp();
    const { cookie, words } = await setupAccount(app);
    // Majuscules, sans accents, numéros, tirets et retours à la ligne ; un mot abrégé à 4 lettres.
    const typed = words
      .map((word, i) => `${i + 1}. ${(i === 5 ? word.slice(0, 4) : word).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase()}`)
      .join(' -\n');
    const response = await resetPassword(app, typed);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: { id: 'account', name: 'Alice' }, expiresAt: expect.any(String) });
    const fresh = cookiePair(sessionCookieOf(response));

    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', fresh)).status).toBe(200);
    expect((await login(app, 'Alice', PASSWORD)).status).toBe(401);
    expect((await login(app, 'Alice', 'nouveau-mot-de-passe')).status).toBe(200);

    // La phrase resservira.
    expect((await resetPassword(app, words.join(' '), 'encore-un-autre-mot')).status).toBe(200);
  });

  it('refuse une phrase fausse, incomplète ou un mot de passe trop court, et limite les essais', async () => {
    const app = buildApp({ maxFailuresPerIp: 2 });
    const { words } = await setupAccount(app);
    expect((await resetPassword(app, words.join(' '), 'court')).body.error.code).toBe('VALIDATION_ERROR');
    const swapped = [...words.slice(1), words[0]].join(' ');
    expect((await resetPassword(app, swapped)).body.error.code).toBe('RECOVERY_PHRASE_INVALID');
    expect((await resetPassword(app, words.slice(0, 11).join(' '))).body.error.code).toBe('RECOVERY_PHRASE_INVALID');
    // Même la bonne phrase est refusée une fois la limite atteinte (limite commune avec la connexion).
    const blocked = await resetPassword(app, words.join(' '));
    expect(blocked.status).toBe(429);
  });

  it('renouvelle la phrase avec le mot de passe actuel : l’ancienne ne sert plus', async () => {
    const app = buildApp();
    const { cookie, words } = await setupAccount(app);
    const regenerate = (currentPassword: string) =>
      request(app).post('/api/v1/auth/recovery-phrase').set(CSRF).set('Cookie', cookie).send({ currentPassword });

    const wrong = await regenerate('faux');
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    clock = new Date('2026-11-23T12:30:00.000Z');
    const renewed = await regenerate(PASSWORD);
    expect(renewed.status).toBe(201);
    expect(renewed.body.createdAt).toBe('2026-11-23T12:30:00.000Z');
    expect(renewed.body.words).toHaveLength(12);

    expect((await resetPassword(app, words.join(' '))).status).toBe(403);
    expect((await resetPassword(app, (renewed.body.words as string[]).join(' '))).status).toBe(200);
  });

  it('sans phrase (codes supprimés par la mise à jour) : état « non configurée », réinitialisation refusée', async () => {
    await ensureTestAccount(db, 'Alice', PASSWORD);
    const app = buildApp();
    const cookie = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));
    expect((await request(app).get('/api/v1/auth/recovery-phrase').set('Cookie', cookie)).body).toEqual({ configured: false, createdAt: null });
    expect((await resetPassword(app, 'abeille '.repeat(12))).body.error.code).toBe('RECOVERY_PHRASE_INVALID');
  });

  it('protège la phrase, n’a plus de code écrit dans les journaux, et répond 409 sans compte', async () => {
    const app = buildApp();
    expect((await request(app).get('/api/v1/auth/recovery-phrase')).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/recovery-phrase').set(CSRF).send({ currentPassword: PASSWORD })).status).toBe(401);
    // L'ancienne adresse du code écrit dans les journaux n'est plus publique (inconnue : 401 sans session).
    expect((await request(app).post('/api/v1/auth/password-reset/log-code').set(CSRF).send()).status).toBe(401);
    expect((await resetPassword(app, 'abeille '.repeat(12))).body.error.code).toBe('SETUP_REQUIRED');
  });
});

describe('cycle de vie de la session', () => {
  beforeEach(() => ensureTestAccount(db, 'Alice', PASSWORD));

  it('déconnecte et rend le cookie inutilisable', async () => {
    const app = buildApp();
    const cookie = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));
    const logout = await request(app).post('/api/v1/auth/logout').set(CSRF).set('Cookie', cookie);
    expect(logout.status).toBe(204);
    expect(sessionCookieOf(logout)).toMatch(/Max-Age=0/);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('expire après la durée configurée', async () => {
    const app = buildApp();
    const cookie = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));
    clock = new Date('2026-11-23T13:00:01.000Z');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it("se prolonge à l'usage (au plus une écriture toutes les 5 minutes)", async () => {
    const app = buildApp();
    const cookie = cookiePair(sessionCookieOf(await login(app, 'Alice', PASSWORD)));

    clock = new Date('2026-11-23T12:02:00.000Z');
    const early = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(early.headers['set-cookie']).toBeUndefined();
    expect(early.body.expiresAt).toBe('2026-11-23T13:00:00.000Z');

    clock = new Date('2026-11-23T12:45:00.000Z');
    const renewed = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(renewed.body.expiresAt).toBe('2026-11-23T13:45:00.000Z');
    expect(sessionCookieOf(renewed)).toMatch(/Max-Age=3600/);
  });
});

describe('limitation des tentatives', () => {
  beforeEach(() => ensureTestAccount(db, 'Alice', PASSWORD));

  it('bloque une adresse IP après trop d échecs, même avec le bon mot de passe', async () => {
    const app = buildApp({ maxFailuresPerIp: 3 });
    for (let i = 0; i < 3; i += 1) {
      expect((await login(app, 'Alice', 'faux')).status).toBe(401);
    }
    const blocked = await login(app, 'Alice', PASSWORD);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    clock = new Date(clock.getTime() + 61_000);
    expect((await login(app, 'Alice', PASSWORD)).status).toBe(200);
  });
});

describe('reverse proxy et chemin de publication', () => {
  beforeEach(() => ensureTestAccount(db, 'Alice', PASSWORD));

  it("sert l'API sous BASE_PATH et limite le cookie à ce chemin", async () => {
    const app = buildApp({ basePath: '/jellyfin-stat' });
    expect((await request(app).get('/jellyfin-stat/api/v1/health')).status).toBe(200);
    expect((await request(app).get('/api/v1/health')).status).toBe(404);
    const response = await request(app)
      .post('/jellyfin-stat/api/v1/auth/login')
      .set(CSRF)
      .send({ username: 'Alice', password: PASSWORD });
    expect(sessionCookieOf(response)).toMatch(/Path=\/jellyfin-stat;/);
  });

  it("retient l'adresse du client transmise par le proxy local (X-Forwarded-For)", async () => {
    await login(buildApp(), 'Alice', PASSWORD).set('X-Forwarded-For', '203.0.113.7');
    const stored = await db.selectFrom('auth_sessions').select('ip').executeTakeFirstOrThrow();
    expect(stored.ip).toBe('203.0.113.7');
  });

  it('fait confiance au seul proxy désigné par TRUST_PROXY (proxy dans un réseau Docker)', async () => {
    const app = buildApp({ trustProxy: '172.16.0.0/12' });
    const trusts = app.get('trust proxy fn') as (address: string, hop: number) => boolean;
    expect(trusts('172.18.0.1', 0)).toBe(true);
    expect(trusts('127.0.0.1', 0)).toBe(false);

    // Requête venue de la boucle locale, hors du sous-réseau désigné : X-Forwarded-For est ignoré.
    await login(app, 'Alice', PASSWORD).set('X-Forwarded-For', '203.0.113.7');
    const stored = await db.selectFrom('auth_sessions').select('ip').executeTakeFirstOrThrow();
    expect(stored.ip).not.toBe('203.0.113.7');
  });
});
