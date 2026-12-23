import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { buildDependencies, type AppDependencies } from '../../../src/container.js';
import type { MediaServerItem } from '../../../src/integrations/media-server.js';
import { createLogger } from '../../../src/lib/logger.js';
import { CatalogRepository } from '../../../src/repositories/catalog.repository.js';
import { createTestDatabase, truncate } from '../support/database.js';
import { ensureTestAccount } from '../support/account.js';
import { loadTestConfig } from '../support/test-env.js';

/**
 * Médias recréés par Jellyfin (fichiers supprimés puis remis : nouveaux identifiants). Les lectures
 * de l'ancienne fiche archivée passent sur la nouvelle, automatiquement ou à la main.
 */

const id = (prefix: string) => prefix.padEnd(32, '0');
const LIB = id('a1');
const LIB_ANIME = id('a2');
const USER = id('b1');
// Ancienne série (archivée, épisodes 1 à 3 dont un sans numéro) et nouvelle (épisodes 1 à 4).
const OLD_SERIES = id('c1');
const OLD_SEASON = id('c2');
const [OLD_E1, OLD_E2, OLD_E3, OLD_EX] = ['c3', 'c4', 'c5', 'c6'].map(id) as [string, string, string, string];
const NEW_SERIES = id('d1');
const NEW_SEASON = id('d2');
const [NEW_E1, NEW_E2, NEW_E3, NEW_E4] = ['d3', 'd4', 'd5', 'd6'].map(id) as [string, string, string, string];
const OLD_MOVIE = id('e1');
const NEW_MOVIE = id('e2');
const OTHER_MOVIE = id('e3');
const NOW = new Date('2026-11-30T12:00:00.000Z');
const MINUTE = 60_000;
const PASSWORD = 'secours-tres-long-123';

const db = createTestDatabase();
const logger = createLogger({ level: 'silent', appEnv: 'test' });
let deps: AppDependencies;
let app: Express;
let cookie: string;

const TABLES = ['stat_watch_sessions', 'stat_watches', 'playback_events', 'playback_sessions', 'media_files', 'media_items', 'users', 'libraries', 'auth_sessions', 'app_settings'];

beforeEach(async () => {
  await truncate(db, TABLES);
  deps = buildDependencies(loadTestConfig({ DATA_SOURCE: 'demo' }), logger, db, { now: () => NOW });
  app = createApp(deps);
  await ensureTestAccount(db, 'secours', PASSWORD);
  const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password: PASSWORD });
  cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';

  const seen = { first_seen_at: NOW, last_synced_at: NOW };
  await db.insertInto('libraries').values([
    { id: LIB, name: 'Séries', collection_type: 'tvshows', ...seen },
    { id: LIB_ANIME, name: 'Animés', collection_type: 'tvshows', ...seen },
  ]).execute();
  await db.insertInto('users').values({ id: USER, name: 'Alice', ...seen }).execute();
});
afterAll(() => db.destroy());

type ItemValues = {
  id: string;
  type: 'Movie' | 'Series' | 'Season' | 'Episode';
  name: string;
  library?: string | null;
  series?: string;
  season?: string;
  index?: number | null;
  year?: number | null;
  archived?: boolean;
  imdb?: string;
  tmdb?: string;
  /** Fiche minimale de l'import Jellystat (sans bibliothèque si `library` vaut `null`). */
  placeholder?: boolean;
  premiere?: string;
  seasonNumber?: number;
};

async function insertItems(items: readonly ItemValues[]): Promise<void> {
  await db
    .insertInto('media_items')
    .values(
      items.map((item) => ({
        id: item.id,
        type: item.type,
        name: item.name,
        library_id: item.library === undefined ? LIB : item.library,
        series_id: item.series ?? null,
        season_id: item.season ?? null,
        index_number: item.index ?? null,
        parent_index_number: item.type === 'Episode' && !item.placeholder ? (item.seasonNumber ?? 1) : null,
        production_year: item.year === undefined ? 2026 : item.year,
        runtime_ticks: 45 * MINUTE * 10_000,
        imdb_id: item.imdb ?? null,
        tmdb_id: item.tmdb ?? null,
        archived_at: item.archived ? NOW : null,
        is_placeholder: item.placeholder ? 1 : 0,
        premiere_date: item.premiere ? new Date(item.premiere) : null,
        first_seen_at: NOW,
        last_synced_at: NOW,
      })),
    )
    .execute();
}

/** Ancienne série archivée (sans identifiants : supprimée avant la migration 0013) et la nouvelle. */
async function insertSeries(options: { newLibrary?: string; newName?: string } = {}): Promise<void> {
  await insertItems([
    { id: OLD_SERIES, type: 'Series', name: "L'impératrice remariée", archived: true },
    { id: OLD_SEASON, type: 'Season', name: 'Saison 1', series: OLD_SERIES, index: 1, archived: true },
    { id: OLD_E1, type: 'Episode', name: 'Épisode 1', series: OLD_SERIES, season: OLD_SEASON, index: 1, archived: true },
    { id: OLD_E2, type: 'Episode', name: 'Épisode 2', series: OLD_SERIES, season: OLD_SEASON, index: 2, archived: true },
    { id: OLD_E3, type: 'Episode', name: 'Épisode 3', series: OLD_SERIES, season: OLD_SEASON, index: 3, archived: true },
    { id: OLD_EX, type: 'Episode', name: 'Bonus', series: OLD_SERIES, season: OLD_SEASON, index: null, archived: true },
    { id: NEW_SERIES, type: 'Series', name: options.newName ?? "L'Impératrice Remariée", library: options.newLibrary ?? LIB, tmdb: '230923' },
    { id: NEW_SEASON, type: 'Season', name: 'Saison 1', series: NEW_SERIES, index: 1, library: options.newLibrary ?? LIB },
    ...[NEW_E1, NEW_E2, NEW_E3, NEW_E4].map((episode, i) => ({
      id: episode, type: 'Episode' as const, name: `Épisode ${i + 1}`, series: NEW_SERIES, season: NEW_SEASON, index: i + 1, library: options.newLibrary ?? LIB,
    })),
  ]);
}

let sessionCounter = 0;
async function insertSession(item: string, start: string, extra: { series?: string; season?: string } = {}): Promise<void> {
  sessionCounter += 1;
  const startedAt = new Date(start);
  const endedAt = new Date(startedAt.getTime() + 44 * MINUTE);
  await db
    .insertInto('playback_sessions')
    .values({
      uid: `00000000-0000-4000-8000-${String(sessionCounter).padStart(12, '0')}`,
      source: 'jellystat_import', user_id: USER, item_id: item, series_id: extra.series ?? null, season_id: extra.season ?? null, library_id: LIB,
      started_at: startedAt, ended_at: endedAt, last_event_at: endedAt, state: 'ended', end_reason: 'imported',
      play_duration_ms: 44 * MINUTE, runtime_ticks: 45 * MINUTE * 10_000, max_position_ticks: 44 * MINUTE * 10_000,
    })
    .execute();
}

const sessionsOf = async (item: string) =>
  db.selectFrom('playback_sessions').select(['item_id', 'series_id', 'season_id', 'library_id']).where('item_id', '=', item).execute();
const watchesOf = async (item: string) => db.selectFrom('stat_watches').select(['item_id', 'series_id']).where('item_id', '=', item).execute();
const replacedBy = async (item: string) => (await db.selectFrom('media_items').select('replaced_by').where('id', '=', item).executeTakeFirstOrThrow()).replaced_by;
const post = (path: string, body: object) => request(app).post(`/api/v1${path}`).set('Cookie', cookie).set('X-Requested-With', 'jellyfin-stat').send(body);

describe('rattachement automatique des médias recréés', () => {
  it('déplace les lectures épisode par épisode, garde celles sans équivalent, et recalcule les statistiques', async () => {
    await insertSeries();
    const old = { series: OLD_SERIES, season: OLD_SEASON };
    await insertSession(OLD_E1, '2026-11-06T12:00:00Z', old);
    await insertSession(OLD_E2, '2026-11-06T13:00:00Z', old);
    await insertSession(OLD_EX, '2026-11-06T14:00:00Z', old);
    await insertSession(NEW_E3, '2026-11-29T15:00:00Z', { series: NEW_SERIES, season: NEW_SEASON });
    await deps.statsUpdater.refreshPending();
    expect(await watchesOf(OLD_E1)).toHaveLength(1);

    // Nom écrit autrement (majuscules) : même série, même année, même bibliothèque.
    expect(await deps.mediaMerge.autoMerge()).toBe(1);
    expect(await sessionsOf(NEW_E1)).toEqual([{ item_id: NEW_E1, series_id: NEW_SERIES, season_id: NEW_SEASON, library_id: LIB }]);
    expect(await sessionsOf(NEW_E2)).toHaveLength(1);
    expect(await sessionsOf(OLD_EX)).toEqual([{ item_id: OLD_EX, series_id: OLD_SERIES, season_id: OLD_SEASON, library_id: LIB }]);
    expect([await replacedBy(OLD_SERIES), await replacedBy(OLD_SEASON), await replacedBy(OLD_E1), await replacedBy(OLD_E3), await replacedBy(OLD_EX)]).toEqual([
      // L'épisode 3, sans lecture, est relié lui aussi ; le bonus sans numéro reste seul.
      NEW_SERIES, NEW_SEASON, NEW_E1, NEW_E3, null,
    ]);
    // Anciens visionnages retirés ; les sessions déplacées sont en attente puis recalculées.
    expect(await watchesOf(OLD_E1)).toEqual([]);
    await deps.statsUpdater.refreshPending();
    expect(await watchesOf(NEW_E1)).toEqual([{ item_id: NEW_E1, series_id: NEW_SERIES }]);
    expect(await watchesOf(NEW_E3)).toHaveLength(1);

    const episodes = await request(app).get(`/api/v1/items/${NEW_SERIES}/episodes`).set('Cookie', cookie);
    const counts = episodes.body.seasons[0].episodes.map((episode: { indexNumber: number; watchCount: number }) => [episode.indexNumber, episode.watchCount]);
    expect(counts).toEqual([[1, 1], [2, 1], [3, 1], [4, 0]]);
    const detail = await request(app).get(`/api/v1/items/${OLD_E1}`).set('Cookie', cookie);
    expect(detail.body.replacedBy).toEqual({ id: NEW_E1, name: 'Épisode 1', type: 'Episode', seriesId: NEW_SERIES });

    // Déjà rattachée : rien de plus au passage suivant, même s'il reste une lecture.
    expect(await deps.mediaMerge.autoMerge()).toBe(0);
  });

  it('reconnaît un film par un identifiant commun, même dans une autre bibliothèque', async () => {
    await insertItems([
      { id: OLD_MOVIE, type: 'Movie', name: 'Le Film', imdb: 'tt0001', archived: true },
      { id: NEW_MOVIE, type: 'Movie', name: 'Le Film (version longue)', imdb: 'tt0001', library: LIB_ANIME, year: 2025 },
    ]);
    await insertSession(OLD_MOVIE, '2026-11-20T20:00:00Z');
    expect(await deps.mediaMerge.autoMerge()).toBe(1);
    expect(await sessionsOf(NEW_MOVIE)).toEqual([{ item_id: NEW_MOVIE, series_id: null, season_id: null, library_id: LIB_ANIME }]);
  });

  it('ne fait rien sans correspondance sûre : identifiant contradictoire, plusieurs candidats, ou rien à déplacer', async () => {
    await insertItems([
      { id: OLD_MOVIE, type: 'Movie', name: 'Le Film', imdb: 'tt0001', archived: true },
      // Même titre, mais un autre identifiant IMDb : une autre œuvre.
      { id: NEW_MOVIE, type: 'Movie', name: 'Le Film', imdb: 'tt0002' },
    ]);
    await insertSession(OLD_MOVIE, '2026-11-20T20:00:00Z');
    expect(await deps.mediaMerge.autoMerge()).toBe(0);

    // Série : deux nouvelles fiches homonymes possibles, donc aucune choisie.
    await insertSeries();
    await insertItems([{ id: OTHER_MOVIE, type: 'Series', name: "L'impératrice remariée" }]);
    await insertSession(OLD_E1, '2026-11-06T12:00:00Z', { series: OLD_SERIES, season: OLD_SEASON });
    expect(await deps.mediaMerge.autoMerge()).toBe(0);
    expect(await replacedBy(OLD_SERIES)).toBeNull();
  });
});

describe('fusion à la main (POST /items/:id/merge)', () => {
  it('rattache une série à une fiche choisie, même nommée autrement, et recalcule aussitôt', async () => {
    await insertSeries({ newName: 'The Remarried Empress', newLibrary: LIB_ANIME });
    await insertSession(OLD_E2, '2026-11-06T13:00:00Z', { series: OLD_SERIES, season: OLD_SEASON });
    expect(await deps.mediaMerge.autoMerge()).toBe(0);

    const response = await post(`/items/${OLD_SERIES}/merge`, { targetId: NEW_SERIES });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ movedSessions: 1, unmatchedSessions: 0 });
    expect(await watchesOf(NEW_E2)).toEqual([{ item_id: NEW_E2, series_id: NEW_SERIES }]);
    expect((await request(app).get(`/api/v1/items/${OLD_SERIES}`).set('Cookie', cookie)).body.replacedBy).toMatchObject({ id: NEW_SERIES, type: 'Series' });
  });

  it('refuse une source encore présente, une destination archivée ou d’un autre type, et un média inconnu', async () => {
    await insertSeries();
    await insertItems([
      { id: OLD_MOVIE, type: 'Movie', name: 'Ancien film', archived: true },
      { id: NEW_MOVIE, type: 'Movie', name: 'Film', archived: true },
    ]);
    expect((await post(`/items/${NEW_SERIES}/merge`, { targetId: OLD_SERIES })).status).toBe(409);
    expect((await post(`/items/${OLD_MOVIE}/merge`, { targetId: NEW_MOVIE })).status).toBe(409);
    expect((await post(`/items/${OLD_SERIES}/merge`, { targetId: NEW_E1 })).status).toBe(409);
    // Épisode encore présent dans Jellyfin.
    expect((await post(`/items/${NEW_E2}/merge`, { targetId: NEW_E1 })).status).toBe(409);
    expect((await post(`/items/${id('ff')}/merge`, { targetId: NEW_SERIES })).status).toBe(404);
    expect((await post(`/items/${OLD_SERIES}/merge`, { targetId: 'pas-un-id' })).status).toBe(400);
    expect((await request(app).post(`/api/v1/items/${OLD_SERIES}/merge`).set('X-Requested-With', 'jellyfin-stat').send({ targetId: NEW_SERIES })).status).toBe(401);
  });
});

describe('fiches minimales de l’import Jellystat', () => {
  // Ancienne fiche de l'import (ancien identifiant, sans bibliothèque) et série actuelle à deux saisons.
  const [PH_SERIES, PH_SEASON, PH_E4, PH_TECH] = ['f1', 'f2', 'f3', 'f4'].map(id) as [string, string, string, string];
  const [FALLOUT, S1, S2, S1E4, S2E4, S2E5] = ['91', '92', '93', '94', '95', '96'].map(id) as [string, string, string, string, string, string];
  const [PH_MOVIE, MOVIE] = ['97', '98'].map(id) as [string, string];
  const placeholder = { placeholder: true, library: null, year: null };

  async function insertFallout(): Promise<void> {
    await insertItems([
      { id: PH_SERIES, type: 'Series', name: 'Fallout', ...placeholder },
      { id: PH_SEASON, type: 'Season', name: 'Saison', series: PH_SERIES, ...placeholder },
      { id: PH_E4, type: 'Episode', name: 'Épisode 4', series: PH_SERIES, season: PH_SEASON, ...placeholder },
      { id: PH_TECH, type: 'Episode', name: 'HEVC @ 1 151 kb/s', series: PH_SERIES, season: PH_SEASON, ...placeholder },
      { id: FALLOUT, type: 'Series', name: 'Fallout' },
      { id: S1, type: 'Season', name: 'Saison 1', series: FALLOUT, index: 1 },
      { id: S2, type: 'Season', name: 'Saison 2', series: FALLOUT, index: 2 },
      { id: S1E4, type: 'Episode', name: 'Les Goules', series: FALLOUT, season: S1, index: 4, premiere: '2024-04-10' },
      { id: S2E4, type: 'Episode', name: 'Le Démon dans la neige', series: FALLOUT, season: S2, seasonNumber: 2, index: 4, premiere: '2026-01-07' },
      { id: S2E5, type: 'Episode', name: 'Le Cow-boy', series: FALLOUT, season: S2, seasonNumber: 2, index: 5, premiere: '2026-01-14' },
    ]);
  }
  /** Lecture importée sans bibliothèque connue (hors statistiques tant qu'elle n'est pas rattachée). */
  async function insertImported(item: string, start: string, extra: { series?: string; season?: string } = {}): Promise<void> {
    await insertSession(item, start, extra);
    await db.updateTable('playback_sessions').set({ library_id: null }).where('item_id', '=', item).execute();
  }

  it('rattache automatiquement un film du même titre et un « Épisode N » au plus récent diffusé avant la lecture', async () => {
    await insertFallout();
    await insertItems([
      { id: PH_MOVIE, type: 'Movie', name: '\u200EDes Minions et des monstres', ...placeholder },
      { id: MOVIE, type: 'Movie', name: 'Des Minions et des Monstres', library: LIB_ANIME },
    ]);
    await insertImported(PH_E4, '2026-01-09T11:22:40Z', { series: PH_SERIES, season: PH_SEASON });
    await insertImported(PH_TECH, '2026-02-10T20:00:00Z', { series: PH_SERIES, season: PH_SEASON });
    await insertImported(PH_MOVIE, '2026-08-13T20:00:00Z');
    await deps.statsUpdater.refreshPending();
    expect(await watchesOf(PH_E4)).toEqual([]);

    // Le film et l'épisode 4 ; l'épisode au nom technique reste (fusion à la main).
    expect(await deps.mediaMerge.autoMerge()).toBe(2);
    expect(await sessionsOf(S2E4)).toEqual([{ item_id: S2E4, series_id: FALLOUT, season_id: S2, library_id: LIB }]);
    expect(await sessionsOf(MOVIE)).toEqual([{ item_id: MOVIE, series_id: null, season_id: null, library_id: LIB_ANIME }]);
    expect(await sessionsOf(PH_TECH)).toHaveLength(1);
    expect([await replacedBy(PH_E4), await replacedBy(PH_MOVIE), await replacedBy(PH_TECH)]).toEqual([S2E4, MOVIE, null]);
    // La série minimale garde une lecture : elle n'est pas encore marquée remplacée.
    expect(await replacedBy(PH_SERIES)).toBeNull();
    // Bibliothèque connue : les lectures entrent dans les statistiques.
    await deps.statsUpdater.refreshPending();
    expect(await watchesOf(S2E4)).toEqual([{ item_id: S2E4, series_id: FALLOUT }]);
    expect(await watchesOf(MOVIE)).toHaveLength(1);
    expect(await deps.mediaMerge.autoMerge()).toBe(0);

    // À la main, l'épisode restant : la série et la saison minimales, vides, sont remplacées à leur tour.
    const response = await post(`/items/${PH_TECH}/merge`, { targetId: S2E5 });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ movedSessions: 1, unmatchedSessions: 0 });
    expect(await sessionsOf(S2E5)).toEqual([{ item_id: S2E5, series_id: FALLOUT, season_id: S2, library_id: LIB }]);
    expect(await watchesOf(S2E5)).toHaveLength(1);
    expect([await replacedBy(PH_SERIES), await replacedBy(PH_SEASON)]).toEqual([FALLOUT, S2]);
    const detail = await request(app).get(`/api/v1/items/${PH_TECH}`).set('Cookie', cookie);
    expect(detail.body.replacedBy).toEqual({ id: S2E5, name: 'Le Cow-boy', type: 'Episode', seriesId: FALLOUT });
  });

  it('ne rattache rien automatiquement quand deux séries portent le même nom', async () => {
    await insertFallout();
    await insertItems([{ id: OTHER_MOVIE, type: 'Series', name: 'FALLOUT', library: LIB_ANIME }]);
    await insertImported(PH_E4, '2026-01-09T11:22:40Z', { series: PH_SERIES, season: PH_SEASON });
    expect(await deps.mediaMerge.autoMerge()).toBe(0);
  });

  it('fusionne à la main une série minimale : épisodes retrouvés par leur titre ou « Épisode N »', async () => {
    await insertFallout();
    await insertImported(PH_E4, '2026-01-09T11:22:40Z', { series: PH_SERIES, season: PH_SEASON });
    await insertImported(PH_TECH, '2026-02-10T20:00:00Z', { series: PH_SERIES, season: PH_SEASON });
    const response = await post(`/items/${PH_SERIES}/merge`, { targetId: FALLOUT });
    expect(response.status).toBe(200);
    // L'épisode au nom technique n'a pas d'équivalent : sa lecture reste sur l'ancienne fiche.
    expect(response.body).toEqual({ movedSessions: 1, unmatchedSessions: 1 });
    expect(await sessionsOf(S2E4)).toHaveLength(1);
    // Vers une fiche minimale : refusé.
    expect((await post(`/items/${PH_TECH}/merge`, { targetId: PH_E4 })).status).toBe(409);
    // D'un épisode vers une série : refusé.
    expect((await post(`/items/${PH_TECH}/merge`, { targetId: FALLOUT })).status).toBe(409);
  });
});

describe('identifiants des bases de métadonnées', () => {
  it('sont enregistrés et mis à jour par la synchronisation du catalogue', async () => {
    const movie: MediaServerItem = {
      id: NEW_MOVIE, type: 'Movie', name: 'Film', sortName: null, parentId: null, seriesId: null, seasonId: null, seriesName: null, seasonName: null,
      indexNumber: null, parentIndexNumber: null, runtimeTicks: null, productionYear: 2026, premiereDate: null, endDate: null, dateCreated: null,
      communityRating: null, officialRating: null, status: null, genres: [], imageTags: {}, backdropImageTags: [], primaryBlurhash: null,
      providerIds: { imdb: 'tt0001', tmdb: '42', tvdb: null }, file: null,
    };
    const catalog = new CatalogRepository(db);
    await catalog.upsertItems([movie], LIB, NOW);
    await catalog.upsertItems([{ ...movie, providerIds: { imdb: 'tt0001', tmdb: null, tvdb: '7' } }], LIB, NOW);
    const row = await db.selectFrom('media_items').select(['imdb_id', 'tmdb_id', 'tvdb_id']).where('id', '=', NEW_MOVIE).executeTakeFirstOrThrow();
    expect(row).toEqual({ imdb_id: 'tt0001', tmdb_id: null, tvdb_id: '7' });
  });
});
