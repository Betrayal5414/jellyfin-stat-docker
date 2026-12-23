import type { CatalogResponse, ItemDetailResponse, LibraryDto, SeriesEpisodesResponse, StatsMediaRefDto } from '@contracts';

const MINUTE = 60_000;
const TICKS_PER_MINUTE = 600_000_000;
export const MOVIE = 'c1'.padEnd(32, '0');
export const SERIES = 'd1'.padEnd(32, '0');
export const SEASON = 'd2'.padEnd(32, '0');
export const LIBRARY = 'a1'.padEnd(32, '0');

export const mediaRef = (overrides: Partial<StatsMediaRefDto> = {}): StatsMediaRefDto => ({
  id: MOVIE, name: 'Film un', type: 'Movie', seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: 2023,
  primaryImageTag: 'affiche', primaryBlurhash: null, isPlaceholder: false, archived: false, ...overrides,
});

/** Fiche d'un film avec son fichier. */
export function movieDetail(): ItemDetailResponse {
  return {
    media: mediaRef(),
    runtimeTicks: 112 * TICKS_PER_MINUTE,
    premiereDate: '2023-05-10T00:00:00.000Z',
    endDate: null,
    dateCreated: '2026-10-01T12:00:00.000Z',
    communityRating: 7.4,
    officialRating: 'Tous publics',
    status: null,
    genres: ['Drame', 'Comédie'],
    backdropImageTag: 'fond',
    library: { id: LIBRARY, name: 'Films' },
    series: null,
    file: {
      fileName: 'Film un (2023).mkv', sizeBytes: 2_503_088_858, bitrate: 3_073_455, container: 'mkv', width: 1920, height: 872,
      streams: [
        { type: 'Video', title: '1080p HEVC SDR', language: null, codec: 'hevc', isDefault: true, isExternal: false, videoRange: 'SDR', channels: null },
        { type: 'Audio', title: 'VFF - French - HE-AAC - 5.1', language: 'fra', codec: 'aac', isDefault: true, isExternal: false, videoRange: null, channels: 6 },
        { type: 'Audio', title: 'VO - English - AAC - 5.1', language: 'eng', codec: 'aac', isDefault: false, isExternal: false, videoRange: null, channels: 6 },
        { type: 'Subtitle', title: 'Français - SUBRIP', language: 'fra', codec: 'subrip', isDefault: false, isExternal: true, videoRange: null, channels: null },
      ],
    },
    content: null,
    replacedBy: null,
  };
}

/** Fiche d'une série. */
export function seriesDetail(): ItemDetailResponse {
  return {
    media: mediaRef({ id: SERIES, name: 'Série', type: 'Series', productionYear: 2020 }),
    runtimeTicks: null, premiereDate: null, endDate: '2022-06-01T00:00:00.000Z', dateCreated: null, communityRating: null, officialRating: null,
    status: 'Ended', genres: ['Science-Fiction'], backdropImageTag: null, library: { id: 'a2'.padEnd(32, '0'), name: 'Séries' }, series: null, file: null,
    content: { seasonCount: 1, episodeCount: 3, sizeBytes: 3_000_000_000 },
    replacedBy: null,
  };
}

const episode = (n: number, watchCount: number, archived = false) => ({
  id: `e${n}`.padEnd(32, '0'), name: `Épisode ${n}`, indexNumber: n, parentIndexNumber: 1, runtimeTicks: 45 * TICKS_PER_MINUTE, premiereDate: null,
  isPlaceholder: false, archived, watchCount, totalPlayMs: watchCount * 45 * MINUTE, userCount: watchCount > 0 ? 1 : 0,
  lastWatchedAt: watchCount > 0 ? '2026-11-23T00:40:00.000Z' : null,
});

/** Épisodes et progression d'une série : 3 épisodes, Bruno en a vu 2. */
export function seriesEpisodes(): SeriesEpisodesResponse {
  return {
    episodeCount: 3,
    seasons: [{ id: SEASON, name: 'Saison 1', indexNumber: 1, episodes: [episode(1, 1), episode(2, 1), episode(3, 0)] }],
    progress: [
      {
        user: { id: 'b2'.padEnd(32, '0'), name: 'Bruno', primaryImageTag: null, archived: false },
        watchedEpisodes: 2, completedEpisodes: 1, totalPlayMs: 75 * MINUTE,
        lastEpisode: { id: 'e2'.padEnd(32, '0'), name: 'Épisode 2', indexNumber: 2, parentIndexNumber: 1 },
        lastWatchedAt: '2026-11-23T00:40:00.000Z',
      },
    ],
  };
}

/** Une page de catalogue de films (dont un média supprimé). */
export function movieCatalog(total = 2): CatalogResponse {
  return {
    period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
    total,
    items: [
      { media: mediaRef(), dateCreated: '2026-10-01T12:00:00.000Z', watchCount: 3, totalPlayMs: 300 * MINUTE, userCount: 2, lastWatchedAt: '2026-11-21T20:51:00.000Z' },
      { media: mediaRef({ id: 'c4'.padEnd(32, '0'), name: 'Film supprimé', isPlaceholder: true, primaryImageTag: null, productionYear: null }), dateCreated: null, watchCount: 0, totalPlayMs: 0, userCount: 0, lastWatchedAt: null },
    ],
  };
}

export const library = (overrides: Partial<LibraryDto> = {}): LibraryDto => ({
  id: LIBRARY, name: 'Films', collectionType: 'movies', primaryImageTag: null, isTracked: true, archived: false,
  watchCount: 12, totalPlayMs: 600 * MINUTE, userCount: 3, lastWatchedAt: '2026-11-23T20:00:00.000Z', lastWatchedTitle: 'Film un',
  itemCounts: { Movie: 551 }, sizeBytes: 2_200_000_000_000, contentRuntimeMs: 1_000 * 60 * MINUTE,
  ...overrides,
});
