import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import type { GithubReleasesClient } from '../../../src/services/updates/github-releases.js';
import { ensureTestAccount } from '../support/account.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { loadTestConfig } from '../support/test-env.js';

const PASSWORD = 'mot-de-passe-tres-long';
const CSRF = { 'X-Requested-With': 'jellyfin-stat' };
const db = createTestDatabase();

const client: GithubReleasesClient = {
  latest: vi.fn(async () => ({ tag: 'v9.9', body: '### Points forts\n- Essai', publishedAt: null, htmlUrl: 'https://github.com/r', assets: [] })),
  fetchAsset: vi.fn(async () => Buffer.alloc(0)),
  downloadAsset: vi.fn(async () => ({ bytes: 0, sha256: '' })),
};

let app: Express;
let cookie: string;

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await truncate(db, ['auth_sessions', 'app_settings']);
  const deps = buildDependencies(loadTestConfig({ DATA_SOURCE: 'jellyfin' }), createLogger({ level: 'silent', appEnv: 'test' }), db, {
    updates: { client, currentVersion: '0.8' },
  });
  app = createApp(deps);
  await ensureTestAccount(db, 'admin', PASSWORD);
  const response = await request(app).post('/api/v1/auth/login').set(CSRF).send({ username: 'admin', password: PASSWORD });
  cookie = (response.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
});

describe('API des mises à jour', () => {
  it('exige une session', async () => {
    const response = await request(app).get('/api/v1/updates').set(CSRF);
    expect(response.status).toBe(401);
  });

  it('enregistre le dépôt et le jeton sans jamais renvoyer le jeton, puis vérifie la dernière version', async () => {
    const saved = await request(app).put('/api/v1/updates/settings').set(CSRF).set('Cookie', cookie).send({ repository: 'proprietaire/depot', token: 'github_pat_secret' });
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.body)).not.toContain('github_pat_secret');
    expect(saved.body).toMatchObject({ repository: 'proprietaire/depot', hasToken: true, currentVersion: '0.8', available: false, unavailableReason: 'not_production' });

    const checked = await request(app).post('/api/v1/updates/check').set(CSRF).set('Cookie', cookie);
    expect(checked.status).toBe(200);
    expect(checked.body).toMatchObject({ updateAvailable: true, latest: { tag: 'v9.9', version: '9.9', installable: false }, lastError: null });

    const invalid = await request(app).put('/api/v1/updates/settings').set(CSRF).set('Cookie', cookie).send({ repository: 'pas un dépôt' });
    expect(invalid.status).toBe(400);
  });

  it('exige le mot de passe pour installer, et refuse hors production', async () => {
    const wrong = await request(app).post('/api/v1/updates/install').set(CSRF).set('Cookie', cookie).send({ password: 'faux-mot-de-passe' });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    const refused = await request(app).post('/api/v1/updates/install').set(CSRF).set('Cookie', cookie).send({ password: PASSWORD });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('UPDATES_UNAVAILABLE');
  });

  it('signale une vérification impossible sans dépôt configuré', async () => {
    const response = await request(app).post('/api/v1/updates/check').set(CSRF).set('Cookie', cookie);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('UPDATES_UNAVAILABLE');
  });
});
