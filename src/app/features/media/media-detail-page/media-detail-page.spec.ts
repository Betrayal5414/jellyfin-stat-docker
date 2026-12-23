import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ItemDetailResponse, ItemStatsResponse, StatsOverviewResponse, TimeseriesResponse, TopUsersResponse } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { MOVIE, SERIES, mediaRef, movieDetail, seriesDetail, seriesEpisodes } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus, stubResizeObserver } from '../../../../testing/test-helpers';
import { MediaDetailPage } from './media-detail-page';

const MINUTE = 60_000;
const period = { from: '2026-10-26', to: '2026-11-24', since: null, timezone: 'Europe/Paris' };
const stats = (detail: ItemDetailResponse): ItemStatsResponse => ({
  media: detail.media,
  timezone: 'Europe/Paris',
  totals: { watchCount: 4, totalPlayMs: 400 * MINUTE, completedCount: 3, userCount: 2, itemCount: 1, firstWatchedAt: '2026-09-01T18:00:00.000Z', lastWatchedAt: '2026-11-21T20:51:00.000Z' },
  windows: [
    { key: 'today', watchCount: 0, totalPlayMs: 0 },
    { key: 'last7Days', watchCount: 1, totalPlayMs: 111 * MINUTE },
    { key: 'last30Days', watchCount: 3, totalPlayMs: 300 * MINUTE },
    { key: 'all', watchCount: 4, totalPlayMs: 400 * MINUTE },
  ],
});
const overview: StatsOverviewResponse = {
  period,
  totals: { watchCount: 3, totalPlayMs: 300 * MINUTE, completedCount: 2, userCount: 2, itemCount: 1, firstWatchedAt: '2026-11-01T18:00:00.000Z', lastWatchedAt: '2026-11-21T20:51:00.000Z' },
  byMediaType: [],
  byLibrary: [],
};
const viewers: TopUsersResponse = {
  period,
  items: [{ user: { id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null, archived: false }, watchCount: 2, totalPlayMs: 222 * MINUTE, completedCount: 2, itemCount: 1, lastWatchedAt: null }],
};
const timeseries: TimeseriesResponse = { period, granularity: 'day', groupBy: 'mediaType', periods: ['2026-11-21'], series: [{ key: 'Movie', label: 'Films', values: [{ watchCount: 1, totalPlayMs: 111 * MINUTE }] }] };

beforeAll(() => stubResizeObserver());

describe('fiche d’un film ou d’une série', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [MediaDetailPage], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(id: string, detail: (request: TestRequest) => void) {
    const fixture = TestBed.createComponent(MediaDetailPage);
    fixture.componentRef.setInput('id', id);
    const requests: TestRequest[] = [];
    const answer = (url: string, body: object) => {
      for (const request of http.match((r) => r.url === `api/v1/${url}`)) {
        request.flush(body);
        requests.push(request);
      }
    };
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      for (const request of http.match(`api/v1/items/${id}`)) detail(request);
      const loaded = id === SERIES ? seriesDetail() : movieDetail();
      answer(`items/${id}/stats`, stats(loaded));
      answer(`items/${id}/episodes`, seriesEpisodes());
      answer('stats/overview', overview);
      answer('stats/top-users', viewers);
      answer('history/watches', { total: 1, items: [historyWatch([playbackSession()])] });
      answer('stats/timeseries', timeseries);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return { element: fixture.nativeElement as HTMLElement, requests };
  }

  it('présente un film : en-tête, chiffres, spectateurs et fichier, sans violation AXE', async () => {
    const { element, requests } = await render(MOVIE, (request) => request.flush(movieDetail()));
    expect(element.querySelector('h1')?.textContent).toBe('Film un');
    expect(element.querySelector('a[href="/films"]')?.textContent).toContain('Retour aux films');
    const figures = [...element.querySelectorAll('app-key-figures p')].map((line) => line.textContent?.trim());
    expect(figures.slice(0, 4)).toEqual(['Visionnages', '3', 'Spectateurs', '2']);
    // Pas de temps de visionnage (il répéterait « En bref ») : première et dernière lecture à la place.
    expect(figures).toContain('Première lecture');
    expect(figures).toContain('Dernière lecture');
    expect(figures).not.toContain('Temps de visionnage');
    expect(element.querySelector('app-key-figures li')?.textContent).toContain('2 terminés');
    for (const request of requests.filter((r) => r.request.url.startsWith('api/v1/stats/') || r.request.url === 'api/v1/history/watches')) {
      expect(request.request.params.get('itemId')).toBe(MOVIE);
    }
    expect(element.querySelector('app-ranked-users')?.textContent).toContain('Alice');
    expect(element.querySelector('app-media-file')?.textContent).toContain('Film un (2023).mkv');
    expect(element.querySelector('app-series-seasons')).toBeNull();
    expect(element.textContent).toContain('Films');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('présente une série : contenu, saisons et progression, sans violation AXE', async () => {
    // Jellyfin peut donner un « fichier » à une série (son dossier) : il n'est pas affiché.
    const { element } = await render(SERIES, (request) => request.flush({ ...seriesDetail(), file: movieDetail().file }));
    expect(element.querySelector('h1')?.textContent).toBe('Série');
    expect([...element.querySelectorAll('.hero__facts > span:not(.hero__dot):not(.hero__age):not(.hero__gauge)')].map((fact) => fact.textContent?.trim())).toEqual(['2020 – 2022', 'Terminée']);
    const facts = Object.fromEntries([...element.querySelectorAll('.facts > div')].map((line) => [line.querySelector('dt')?.textContent, line.querySelector('dd')?.textContent]));
    expect(facts).toMatchObject({ Saisons: '1', Épisodes: '3', Taille: '3 Go', Bibliothèque: 'Séries' });
    expect(element.querySelectorAll('app-series-seasons tbody tr')).toHaveLength(3);
    expect(element.querySelector('app-series-progress')?.textContent).toContain('2 / 3');
    expect(element.querySelector('app-media-file')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('présente un épisode : sa série, son numéro, ses chiffres et son fichier, sans violation AXE', async () => {
    const EPISODE = 'e1'.padEnd(32, '0');
    const detail: ItemDetailResponse = {
      ...movieDetail(),
      media: mediaRef({ id: EPISODE, name: 'Pilote', type: 'Episode', seriesId: SERIES, indexNumber: 1, parentIndexNumber: 1 }),
      genres: [],
      backdropImageTag: null,
      library: { id: 'a2'.padEnd(32, '0'), name: 'Séries' },
      series: { id: SERIES, name: 'Série' },
    };
    const { element, requests } = await render(EPISODE, (request) => request.flush(detail));
    expect(element.querySelector('h1')?.textContent).toBe('Pilote');
    expect(element.querySelector(`a[href="/series/${SERIES}"]`)?.textContent).toContain('Retour à « Série »');
    expect([...element.querySelectorAll('.hero__facts > span:not(.hero__dot):not(.hero__age):not(.hero__gauge)')].map((fact) => fact.textContent?.trim())).toEqual(['Série', 'Saison 1 · Épisode 1', '2023', '1 h 52']);
    expect(element.querySelector('.hero__age')?.textContent).toContain('TP');
    expect(element.querySelector('.hero__gauge')?.getAttribute('aria-label')).toBe('Note du public : 7,4 sur 10');
    const facts = Object.fromEntries([...element.querySelectorAll('.facts > div')].map((line) => [line.querySelector('dt')?.textContent, line.querySelector('dd')?.textContent]));
    expect(facts).toMatchObject({ Série: 'Série', Saison: '1', Épisode: '1', Bibliothèque: 'Séries' });
    // Statistiques filtrées sur l'épisode ; ni saisons ni progression.
    expect(requests.some((r) => r.request.url === 'api/v1/stats/overview')).toBe(true);
    for (const request of requests.filter((r) => r.request.url.startsWith('api/v1/stats/') || r.request.url === 'api/v1/history/watches')) {
      expect(request.request.params.get('itemId')).toBe(EPISODE);
    }
    expect(element.querySelector('app-series-seasons')).toBeNull();
    expect(element.querySelector('app-media-file')?.textContent).toContain('Film un (2023).mkv');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('annonce un média introuvable, sans notification ni autre requête', async () => {
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const unknown = 'ff'.padEnd(32, '0');
    const { element, requests } = await render(unknown, (request) =>
      request.flush({ error: { code: 'NOT_FOUND', message: 'Média introuvable.' } }, { status: 404, statusText: 'Not Found' }),
    );
    expect(element.querySelector('h1')?.textContent).toBe('Média introuvable');
    expect(requests).toHaveLength(0);
    expect(add).not.toHaveBeenCalled();
  });
});
