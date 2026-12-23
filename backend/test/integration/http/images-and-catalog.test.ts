import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies } from '../../../src/container.js';
import { createLogger } from '../../../src/lib/logger.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { FAKE_JELLYFIN_API_KEY, FakeJellyfin } from '../support/fake-jellyfin.js';
import { SettingsRepository } from '../../../src/repositories/settings.repository.js';
import { JellyfinConnectionService } from '../../../src/services/settings/jellyfin-connection.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/** Relais des images Jellyfin et ajouts récents du catalogue (données fictives). */

const id = (prefix: string) => prefix.padEnd(32, '0');
const [LIB, LIB_OFF, MOVIE, OLD_MOVIE, ARCHIVED, GHOST, OFF_MOVIE, SERIES, SEASON, EPISODE, USER] = [
  'a1', 'a2', 'c1', 'c2', 'c3', 'c4', 'c5', 'd1', 'd2', 'e1', 'b1',
].map(id) as [string, string, string, string, string, string, string, string, string, string, string];
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const PASSWORD = 'secours-tres-long-123';
const NOW = new Date('2026-11-23T12:00:00.000Z');

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
const jellyfin = new FakeJellyfin([]);
let app: Express;
let cookie: string;

async function buildApp(dataSource: 'jellyfin' | 'demo'): Promise<{ app: Express; cookie: string }> {
  const config = loadTestConfig({ DATA_SOURCE: dataSource });
  await new JellyfinConnectionService(new SettingsRepository(db), config.security.secretKey).save({ url: jellyfin.url, apiKey: FAKE_JELLYFIN_API_KEY });
  const built = createApp(buildDependencies(config, logger, db, { now: () => NOW, jellyfinHttpOptions: { retries: 0, timeoutMs: 2000 } }));
  await ensureTestAccount(db, 'secours', PASSWORD);
  const login = await request(built).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password: PASSWORD });
  return { app: built, cookie: (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '' };
}

beforeAll(async () => {
  await jellyfin.start();
});
afterAll(async () => {
  await jellyfin.stop();
  await db.destroy();
});
beforeEach(async () => {
  jellyfin.reset();
  await truncate(db, ['media_items', 'libraries', 'auth_sessions', 'app_settings']);
  ({ app, cookie } = await buildApp('jellyfin'));
});

const get = (path: string) => request(app).get(`/api/v1${path}`).set('Cookie', cookie);
const imageRequests = () => jellyfin.requests.filter((r) => r.path.includes('/Images/') || r.path.includes('/UserImage'));

describe('relais des images Jellyfin', () => {
  it('relaie une affiche avec un cache long quand sa version est connue, à une largeur arrondie', async () => {
    jellyfin.images.set(`${MOVIE}/Primary`, { contentType: 'image/png', data: PNG });
    const response = await get(`/images/items/${MOVIE}/Primary?tag=abc123&width=100`).buffer(true);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(Buffer.compare(response.body as Buffer, PNG)).toBe(0);
    const [sent] = imageRequests();
    expect(sent?.path).toBe(`/jellyfin/Items/${MOVIE}/Images/Primary?tag=abc123&maxWidth=160&quality=90`);
    // La clé API passe dans l'en-tête, jamais dans l'adresse.
    expect(sent?.path).not.toContain(FAKE_JELLYFIN_API_KEY);
    expect(sent?.authorization).toContain('Token=');
  });

  it('met en cache une heure seulement une image sans version, et relaie la photo d’un utilisateur', async () => {
    jellyfin.images.set(`${MOVIE}/Backdrop`, { contentType: 'image/jpeg', data: PNG });
    jellyfin.images.set(`${USER}/Profile`, { contentType: 'image/webp', data: PNG });
    const backdrop = await get(`/images/items/${MOVIE}/Backdrop`);
    expect(backdrop.status).toBe(200);
    expect(backdrop.headers['cache-control']).toBe('private, max-age=3600');
    const avatar = await get(`/images/users/${USER}?tag=f00d`);
    expect(avatar.status).toBe(200);
    expect(avatar.headers['content-type']).toBe('image/webp');
    expect(imageRequests().at(-1)?.path).toBe(`/jellyfin/UserImage?userId=${USER}&tag=f00d`);
  });

  it('répond 404 pour une image absente ou dans un format refusé (SVG)', async () => {
    expect((await get(`/images/items/${MOVIE}/Primary`)).status).toBe(404);
    jellyfin.images.set(`${MOVIE}/Logo`, { contentType: 'image/svg+xml', data: Buffer.from('<svg/>') });
    const svg = await get(`/images/items/${MOVIE}/Logo`);
    expect(svg.status).toBe(404);
    expect(svg.body.error.code).toBe('NOT_FOUND');
  });

  it('refuse les paramètres invalides sans interroger Jellyfin, et exige une session', async () => {
    for (const path of [`/images/items/pas-un-id/Primary`, `/images/items/${MOVIE}/Banner`, `/images/items/${MOVIE}/Primary?width=10`, `/images/items/${MOVIE}/Primary?tag=../x`]) {
      expect((await get(path)).status).toBe(400);
    }
    expect(imageRequests()).toHaveLength(0);
    expect((await request(app).get(`/api/v1/images/items/${MOVIE}/Primary`)).status).toBe(401);
  });

  it('répond 503 si Jellyfin est en panne, et 404 en mode démonstration (pas d’images)', async () => {
    jellyfin.failing = true;
    const down = await get(`/images/items/${MOVIE}/Primary`);
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('JELLYFIN_UNAVAILABLE');

    jellyfin.failing = false;
    jellyfin.images.set(`${MOVIE}/Primary`, { contentType: 'image/png', data: PNG });
    ({ app, cookie } = await buildApp('demo'));
    expect((await get(`/images/items/${MOVIE}/Primary`)).status).toBe(404);
  });
});

describe('ajouts récents', () => {
  beforeEach(async () => {
    const seen = { first_seen_at: NOW, last_synced_at: NOW };
    await db
      .insertInto('libraries')
      .values([
        { id: LIB, name: 'Films et séries', collection_type: 'mixed', ...seen },
        { id: LIB_OFF, name: 'Non suivie', collection_type: 'movies', is_tracked: 0, ...seen },
      ])
      .execute();
    const item = (values: { id: string; type: 'Movie' | 'Series' | 'Season' | 'Episode'; name: string; created: string | null; library?: string; archived?: boolean; placeholder?: boolean; series?: string; season?: string; index?: number; parent?: number }) => ({
      id: values.id,
      type: values.type,
      name: values.name,
      library_id: values.library ?? LIB,
      series_id: values.series ?? null,
      season_id: values.season ?? null,
      index_number: values.index ?? null,
      parent_index_number: values.parent ?? null,
      date_created: values.created === null ? null : new Date(values.created),
      image_tags: JSON.stringify({ Primary: `tag-${values.id.slice(0, 2)}` }),
      primary_blurhash: values.type === 'Episode' ? null : 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
      archived_at: values.archived ? NOW : null,
      is_placeholder: values.placeholder ? 1 : 0,
      ...seen,
    });
    await db
      .insertInto('media_items')
      .values([
        item({ id: MOVIE, type: 'Movie', name: 'Film récent', created: '2026-11-22T10:00:00Z' }),
        item({ id: OLD_MOVIE, type: 'Movie', name: 'Film ancien', created: '2025-01-01T10:00:00Z' }),
        item({ id: ARCHIVED, type: 'Movie', name: 'Film archivé', created: '2026-11-23T09:00:00Z', archived: true }),
        item({ id: GHOST, type: 'Movie', name: 'Film supprimé', created: '2026-11-23T09:30:00Z', placeholder: true }),
        item({ id: OFF_MOVIE, type: 'Movie', name: 'Film non suivi', created: '2026-11-23T10:00:00Z', library: LIB_OFF }),
        item({ id: SERIES, type: 'Series', name: 'Série', created: '2026-11-23T11:00:00Z' }),
      ])
      .execute();
    await db.insertInto('media_items').values([item({ id: SEASON, type: 'Season', name: 'Saison 1', created: '2026-11-23T11:00:00Z', series: SERIES })]).execute();
    await db
      .insertInto('media_items')
      .values([item({ id: EPISODE, type: 'Episode', name: 'Pilote', created: '2026-11-23T11:30:00Z', series: SERIES, season: SEASON, index: 1, parent: 1 })])
      .execute();
  });

  it('liste films et épisodes du plus récent au plus ancien, sans archives, fiches minimales ni bibliothèques non suivies', async () => {
    const response = await get('/items/recently-added');
    expect(response.status).toBe(200);
    expect(response.body.items.map((i: { id: string }) => i.id)).toEqual([EPISODE, MOVIE, OLD_MOVIE]);
    expect(response.body.items[0]).toEqual({
      id: EPISODE,
      name: 'Pilote',
      type: 'Episode',
      indexNumber: 1,
      parentIndexNumber: 1,
      productionYear: null,
      dateCreated: '2026-11-23T11:30:00.000Z',
      libraryId: LIB,
      primaryImageTag: 'tag-e1',
      primaryBlurhash: null,
      series: { id: SERIES, name: 'Série', primaryImageTag: 'tag-d1', primaryBlurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj' },
    });
    expect(response.body.items[1]).toMatchObject({ type: 'Movie', series: null, primaryImageTag: 'tag-c1' });
  });

  it('filtre par type, par bibliothèque et limite le nombre', async () => {
    expect((await get('/items/recently-added?type=Movie&limit=1')).body.items.map((i: { id: string }) => i.id)).toEqual([MOVIE]);
    expect((await get('/items/recently-added?type=Episode')).body.items).toHaveLength(1);
    expect((await get(`/items/recently-added?libraryId=${LIB_OFF}`)).body.items).toEqual([]);
    for (const query of ['limit=0', 'limit=51', 'type=Series', 'libraryId=x']) {
      expect((await get(`/items/recently-added?${query}`)).status).toBe(400);
    }
  });
});
