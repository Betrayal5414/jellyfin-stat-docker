import { createHash } from 'node:crypto';
import type { MediaServerItem, MediaServerLibrary, MediaServerUser } from '../media-server.js';

/**
 * Catalogue fictif et déterministe du mode démonstration : mêmes données à chaque exécution,
 * titres et noms inventés. Aucune donnée réelle ; rien n'est codé dans le frontend.
 */

const TICKS_PER_MINUTE = 600_000_000;
/** Date de référence fixe : le catalogue ne dépend pas de l'heure d'exécution. */
const REFERENCE_DATE = Date.UTC(2025, 11, 1);
const DAY_MS = 86_400_000;

export function demoId(...parts: (string | number)[]): string {
  return createHash('sha1').update(['demo', ...parts].join('|')).digest('hex').slice(0, 32);
}

/** Entier pseudo-aléatoire déterministe dans [0, max). */
export function demoInt(max: number, ...parts: (string | number)[]): number {
  return parseInt(createHash('sha1').update(['rng', ...parts].join('|')).digest('hex').slice(0, 8), 16) % max;
}

const MOVIE_SUBJECTS = ['Phare', 'Horizon', 'Rivage', 'Sentier', 'Miroir', 'Royaume', 'Archipel', 'Silence', 'Orage', 'Jardin'];
const MOVIE_COMPLEMENTS = ['du Nord', 'oublié', 'des Brumes', 'de Minuit', 'perdu', "d'Argent", 'des Ombres', 'éternel'];
const SERIES_TITLES = [
  'Les Gardiens du Delta',
  'Station Orion',
  'Brigade Nocturne',
  'Les Héritiers',
  'Contre-Courant',
  'Neige Rouge',
];
const GENRES = ['Drame', 'Comédie', 'Thriller', 'Science-Fiction', 'Aventure', 'Animation', 'Policier', 'Fantastique'];
const USER_NAMES = ['Alice', 'Bastien', 'Chloé', 'David', 'Emma', 'Farid'];

export interface DemoCatalog {
  libraries: MediaServerLibrary[];
  users: MediaServerUser[];
  /** Éléments par bibliothèque, dans l'ordre de création. */
  itemsByLibrary: Map<string, MediaServerItem[]>;
  /** Films et épisodes (médias lisibles). */
  playable: MediaServerItem[];
}

function baseItem(partial: Partial<MediaServerItem> & Pick<MediaServerItem, 'id' | 'type' | 'name'>): MediaServerItem {
  return {
    sortName: null,
    parentId: null,
    seriesId: null,
    seasonId: null,
    seriesName: null,
    seasonName: null,
    indexNumber: null,
    parentIndexNumber: null,
    runtimeTicks: null,
    productionYear: null,
    premiereDate: null,
    endDate: null,
    dateCreated: null,
    communityRating: null,
    officialRating: null,
    status: null,
    genres: [],
    imageTags: {},
    backdropImageTags: [],
    primaryBlurhash: null,
    providerIds: { imdb: null, tmdb: null, tvdb: null },
    file: null,
    ...partial,
  };
}

function genresFor(key: string): string[] {
  const first = demoInt(GENRES.length, key, 'g1');
  const second = (first + 1 + demoInt(GENRES.length - 1, key, 'g2')) % GENRES.length;
  return [GENRES[first] ?? 'Drame', GENRES[second] ?? 'Comédie'];
}

function buildMovies(libraryId: string): MediaServerItem[] {
  const movies: MediaServerItem[] = [];
  for (let i = 0; i < 30; i += 1) {
    const subject = MOVIE_SUBJECTS[i % MOVIE_SUBJECTS.length] ?? 'Phare';
    const complement = MOVIE_COMPLEMENTS[(i * 3) % MOVIE_COMPLEMENTS.length] ?? 'perdu';
    const id = demoId('movie', i);
    const year = 1985 + demoInt(40, 'year', i);
    movies.push(
      baseItem({
        id,
        type: 'Movie',
        name: `Le ${subject} ${complement}${i >= 10 ? ` ${Math.floor(i / 10) + 1}` : ''}`,
        parentId: libraryId,
        runtimeTicks: (85 + demoInt(66, 'runtime', i)) * TICKS_PER_MINUTE,
        productionYear: year,
        premiereDate: new Date(Date.UTC(year, demoInt(12, 'month', i), 1 + demoInt(28, 'day', i))),
        dateCreated: new Date(REFERENCE_DATE + demoInt(300, 'created', i) * DAY_MS),
        communityRating: Math.round((5 + demoInt(45, 'rating', i) / 10) * 10) / 10,
        genres: genresFor(id),
        file: { path: null, sizeBytes: (1 + demoInt(8, 'size', i)) * 1_000_000_000, bitrate: 6_000_000, container: 'mkv', mediaStreams: [] },
      }),
    );
  }
  return movies;
}

function buildSeries(libraryId: string): MediaServerItem[] {
  const items: MediaServerItem[] = [];
  SERIES_TITLES.forEach((title, s) => {
    const seriesId = demoId('series', s);
    const firstYear = 2008 + demoInt(15, 'series-year', s);
    const seasonCount = 1 + demoInt(3, 'seasons', s);
    const ended = demoInt(2, 'ended', s) === 0;
    items.push(
      baseItem({
        id: seriesId,
        type: 'Series',
        name: title,
        parentId: libraryId,
        productionYear: firstYear,
        premiereDate: new Date(Date.UTC(firstYear, 0, 15)),
        endDate: ended ? new Date(Date.UTC(firstYear + seasonCount, 5, 1)) : null,
        status: ended ? 'Ended' : 'Continuing',
        dateCreated: new Date(REFERENCE_DATE + demoInt(200, 'series-created', s) * DAY_MS),
        communityRating: Math.round((6 + demoInt(35, 'series-rating', s) / 10) * 10) / 10,
        genres: genresFor(seriesId),
      }),
    );
    for (let season = 1; season <= seasonCount; season += 1) {
      const seasonId = demoId('season', s, season);
      items.push(
        baseItem({
          id: seasonId,
          type: 'Season',
          name: `Saison ${season}`,
          parentId: seriesId,
          seriesId,
          seriesName: title,
          indexNumber: season,
          dateCreated: new Date(REFERENCE_DATE + (demoInt(200, 'season-created', s) + season * 20) * DAY_MS),
        }),
      );
      const episodeCount = 6 + demoInt(5, 'episodes', s, season);
      const episodeMinutes = 22 + demoInt(34, 'episode-runtime', s);
      for (let episode = 1; episode <= episodeCount; episode += 1) {
        items.push(
          baseItem({
            id: demoId('episode', s, season, episode),
            type: 'Episode',
            name: `Épisode ${episode}`,
            parentId: seasonId,
            seriesId,
            seasonId,
            seriesName: title,
            seasonName: `Saison ${season}`,
            indexNumber: episode,
            parentIndexNumber: season,
            runtimeTicks: (episodeMinutes + demoInt(6, 'ep-var', s, season, episode)) * TICKS_PER_MINUTE,
            productionYear: firstYear + season - 1,
            premiereDate: new Date(Date.UTC(firstYear + season - 1, 1, episode * 7)),
            dateCreated: new Date(REFERENCE_DATE + (demoInt(200, 'season-created', s) + season * 20 + episode) * DAY_MS),
            file: { path: null, sizeBytes: 500_000_000 + demoInt(900, 'ep-size', s, season, episode) * 1_000_000, bitrate: 3_000_000, container: 'mkv', mediaStreams: [] },
          }),
        );
      }
    }
  });
  return items;
}

/** Identifiants de tout ce que le mode démo crée (catalogue, utilisateurs, appareils), pour le nettoyage. */
export interface DemoIdentifiers {
  libraryIds: string[];
  userIds: string[];
  itemIds: string[];
  deviceIds: string[];
}

export function demoIdentifiers(): DemoIdentifiers {
  const catalog = demoCatalog();
  const userIds = catalog.users.map((user) => user.id);
  return {
    libraryIds: catalog.libraries.map((library) => library.id),
    userIds,
    itemIds: [...catalog.itemsByLibrary.values()].flat().map((item) => item.id),
    // Mêmes calculs que le client de démonstration (demo-client.ts).
    deviceIds: [...userIds.map((id) => demoId('device', id)), demoId('device', 'idle')],
  };
}

let cached: DemoCatalog | null = null;

export function demoCatalog(): DemoCatalog {
  if (cached) return cached;
  const movieLibrary: MediaServerLibrary = { id: demoId('library', 'movies'), name: 'Films', collectionType: 'movies', primaryImageTag: null };
  const seriesLibrary: MediaServerLibrary = { id: demoId('library', 'tvshows'), name: 'Séries', collectionType: 'tvshows', primaryImageTag: null };

  const movies = buildMovies(movieLibrary.id);
  const series = buildSeries(seriesLibrary.id);
  const users: MediaServerUser[] = USER_NAMES.map((name, i) => ({
    id: demoId('user', name),
    name,
    primaryImageTag: null,
    isAdministrator: i === 0,
    isDisabled: false,
    isHidden: false,
    lastLoginAt: new Date(REFERENCE_DATE + (300 + i) * DAY_MS),
    lastActivityAt: new Date(REFERENCE_DATE + (300 + i) * DAY_MS),
  }));

  cached = {
    libraries: [movieLibrary, seriesLibrary],
    users,
    itemsByLibrary: new Map([
      [movieLibrary.id, movies],
      [seriesLibrary.id, series],
    ]),
    playable: [...movies, ...series.filter((item) => item.type === 'Episode')],
  };
  return cached;
}
