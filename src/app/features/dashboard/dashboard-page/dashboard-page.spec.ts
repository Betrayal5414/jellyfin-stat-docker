import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  HistoryWatchListResponse,
  LibraryListResponse,
  RecentlyAddedResponse,
  SessionBreakdownResponse,
  StatsOverviewResponse,
  TimeseriesResponse,
  TopMediaResponse,
} from '@contracts';
import { historyWatch } from '../../../../testing/history-fixtures';
import { ThemeService } from '../../../core/theme/theme.service';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { library } from '../../../../testing/media-fixtures';
import { DASHBOARD_LIBRARY_KEY, DASHBOARD_PERIOD_KEY, DashboardPage } from './dashboard-page';

const MINUTE = 60_000;
const period = { from: '2026-10-25', to: '2026-11-23', since: null, timezone: 'Europe/Paris' };
const overview: StatsOverviewResponse = {
  period,
  totals: { watchCount: 5, totalPlayMs: 336 * MINUTE, completedCount: 3, userCount: 2, itemCount: 5, firstWatchedAt: '2026-11-10T10:00:00.000Z', lastWatchedAt: '2026-11-23T00:40:00.000Z' },
  byMediaType: [
    { mediaType: 'Episode', watchCount: 2, totalPlayMs: 75 * MINUTE },
    { mediaType: 'Movie', watchCount: 3, totalPlayMs: 261 * MINUTE },
  ],
  byLibrary: [
    { libraryId: 'a1'.padEnd(32, '0'), name: 'Films Animé', watchCount: 3, totalPlayMs: 261 * MINUTE },
    { libraryId: 'a2'.padEnd(32, '0'), name: 'Séries Animé', watchCount: 1, totalPlayMs: 45 * MINUTE },
    { libraryId: null, name: 'Bibliothèque inconnue', watchCount: 1, totalPlayMs: 30 * MINUTE },
  ],
};
const libraries: LibraryListResponse = {
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  items: [
    library({ id: 'a1'.padEnd(32, '0'), name: 'Films Animé', watchCount: 3 }),
    library({ id: 'a2'.padEnd(32, '0'), name: 'Séries Animé', collectionType: 'tvshows', watchCount: 1 }),
  ],
};
const media = (id: string, name: string, type: string) => ({ id, name, type, seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: 2024, primaryImageTag: 'abc', primaryBlurhash: null, isPlaceholder: false, archived: false });
const topMovies: TopMediaResponse = { period, items: [{ media: media('c1'.padEnd(32, '0'), 'Film un', 'Movie'), watchCount: 2, totalPlayMs: 222 * MINUTE, completedCount: 1, userCount: 1, lastWatchedAt: null }] };
const topSeries: TopMediaResponse = { period, items: [{ media: media('d1'.padEnd(32, '0'), 'Série', 'Series'), watchCount: 2, totalPlayMs: 75 * MINUTE, completedCount: 1, userCount: 1, lastWatchedAt: null }] };
const methods: SessionBreakdownResponse = { period, items: [{ key: 'DirectPlay', sessionCount: 3, totalPlayMs: 200 * MINUTE, userCount: 2 }, { key: 'Transcode', sessionCount: 1, totalPlayMs: 30 * MINUTE, userCount: 1 }] };
const clients: SessionBreakdownResponse = { period, items: [{ key: 'Jellyfin Web', sessionCount: 4, totalPlayMs: 246 * MINUTE, userCount: 2 }, { key: null, sessionCount: 1, totalPlayMs: 60 * MINUTE, userCount: 1 }] };
const history: HistoryWatchListResponse = {
  total: 1,
  items: [
    historyWatch([
      {
        id: 9, source: 'websocket', state: 'active', endReason: null,
        user: { id: 'b2'.padEnd(32, '0'), name: 'Bruno', primaryImageTag: null },
        item: { id: 'e2'.padEnd(32, '0'), name: 'Épisode 2', type: 'Episode', indexNumber: 2, parentIndexNumber: 1, deleted: false },
        series: { id: 'd1'.padEnd(32, '0'), name: 'Série' }, seasonId: null, libraryId: null, device: null, client: 'Android TV', playMethod: 'Transcode',
        startedAt: '2026-11-23T11:30:00.000Z', endedAt: null, lastEventAt: '2026-11-23T11:50:00.000Z',
        playDurationMs: 20 * MINUTE, pauseDurationMs: 0, startPositionTicks: 0, endPositionTicks: 0, maxPositionTicks: 0, runtimeTicks: null, isEstimated: false, hasGap: false, counted: null, hiddenAt: null, transcoding: null,
      },
    ]),
  ],
};
const recent = (type: 'Movie' | 'Episode'): RecentlyAddedResponse => ({
  items: [
    {
      id: (type === 'Movie' ? 'c7' : 'e7').padEnd(32, '0'), name: type === 'Movie' ? 'Nouveau film' : 'Pilote', type, indexNumber: type === 'Episode' ? 1 : null, parentIndexNumber: type === 'Episode' ? 1 : null,
      productionYear: 2026, dateCreated: '2026-11-22T10:00:00.000Z', libraryId: null, primaryImageTag: null, primaryBlurhash: null,
      series: type === 'Episode' ? { id: 'd7'.padEnd(32, '0'), name: 'Nouvelle série', primaryImageTag: 'xyz', primaryBlurhash: null } : null,
    },
  ],
});
const timeseries: TimeseriesResponse = {
  period, granularity: 'day', groupBy: 'mediaType', periods: ['2026-11-21', '2026-11-22'],
  series: [
    { key: 'Movie', label: 'Films', values: [{ watchCount: 2, totalPlayMs: 201 * MINUTE }, { watchCount: 0, totalPlayMs: 0 }] },
    { key: 'Episode', label: 'Séries', values: [{ watchCount: 0, totalPlayMs: 0 }, { watchCount: 2, totalPlayMs: 75 * MINUTE }] },
  ],
};

describe('tableau de bord', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    http.verify();
  });

  const matching = (path: string, param?: [string, string]) => (request: { url: string; params: { get(name: string): string | null } }) =>
    request.url === `api/v1/${path}` && (!param || request.params.get(param[0]) === param[1]);

  /** Répond à toutes les requêtes du tableau de bord avec les données de référence. */
  async function flushAll(fixture: { whenStable(): Promise<unknown> }): Promise<TestRequest[]> {
    const flushed: TestRequest[] = [];
    const answer = (path: string, body: object, param?: [string, string]) => {
      for (const request of http.match(matching(path, param))) {
        request.flush(body);
        flushed.push(request);
      }
    };
    // Plusieurs tours : le graphique de « Tout » attend la vue d'ensemble avant de partir.
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      answer('stats/overview', overview);
      answer('stats/top-media', topMovies, ['type', 'Movie']);
      answer('stats/top-media', topSeries, ['type', 'Series']);
      answer('stats/play-methods', methods);
      answer('stats/top-clients', clients);
      answer('history/watches', history);
      answer('items/recently-added', recent('Movie'), ['type', 'Movie']);
      answer('items/recently-added', recent('Episode'), ['type', 'Episode']);
      answer('stats/timeseries', timeseries);
      answer('libraries', libraries);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return flushed;
  }

  it('demande les données de la période (30 jours par défaut) et affiche les chiffres de l’API', async () => {
    const fixture = TestBed.createComponent(DashboardPage);
    const requests = await flushAll(fixture);
    const element = fixture.nativeElement as HTMLElement;

    const overviewRequest = requests.find((r) => r.request.url === 'api/v1/stats/overview')!;
    expect(overviewRequest.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(overviewRequest.request.params.has('since')).toBe(false);
    // Dernières lectures : par visionnage, sans les lectures courtes (comme les statistiques).
    const recentRequest = requests.find((r) => r.request.url === 'api/v1/history/watches')!;
    expect(recentRequest.request.params.get('includeShort')).toBe('false');

    const figures = element.querySelector('app-key-figures')!;
    expect([...figures.querySelectorAll('p')].map((line) => line.textContent?.trim()).join(' | ')).toBe(
      'Visionnages | 5 | Temps de visionnage | 5 h 36 | Utilisateurs actifs | 2 | Médias regardés | 5 | Films et épisodes distincts',
    );
    expect(figures.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('60 % des visionnages terminés');
    expect(element.textContent).toContain('Film un');
    expect(element.textContent).toContain('2 visionnages · 3 h 42');
    expect(element.textContent).toContain('Directe');
    // Méthodes de lecture en part du temps (mesure par défaut) : 3 h 20 sur 3 h 50.
    expect(element.textContent).toContain('87 %');
    expect(element.textContent).toContain('Série - Épisode 2');
    expect(element.textContent).toContain('En cours');
    expect(element.textContent).toContain('Nouvelle série');
    expect(element.textContent).toContain('Inconnu');
    // Répartition par bibliothèque (toutes les bibliothèques choisies).
    expect(element.textContent).toContain('Bibliothèques');
    expect(element.textContent).toContain('Séries Animé');
    expect([...element.querySelectorAll('app-share-list .legend__label')].map((label) => label.textContent)).toContain('Inconnue');
    // Barres empilées, avec la base des pourcentages écrite à côté de chaque groupe.
    expect(element.querySelectorAll('app-share-list p-metergroup').length).toBeGreaterThanOrEqual(3);
    expect(element.textContent).toContain('% du temps de visionnage');
    expect(requests.find((r) => r.request.url === 'api/v1/stats/overview')!.request.params.has('libraryId')).toBe(false);
    // Le graphique a son équivalent textuel.
    expect(element.querySelectorAll('table tbody tr')).toHaveLength(2);

    // Mesure « Nombre » (réglage de Paramètres → Apparence, pas de sélecteur ici) : lectures 3 sur 4 = 75 %.
    expect(element.querySelector('app-share-measure-picker')).toBeNull();
    TestBed.inject(ThemeService).shareMeasure.set('count');
    await fixture.whenStable();
    expect(element.textContent).toContain('% des visionnages');
    expect(element.textContent).toContain('% des lectures, par application');
    expect(element.textContent).toContain('75 %');
  });

  it('ne présente aucune violation AXE une fois chargé', async () => {
    const fixture = TestBed.createComponent(DashboardPage);
    await flushAll(fixture);
    expect(await axeViolations(fixture.nativeElement as HTMLElement)).toEqual([]);
  });

  it('place la répartition après les dernières lectures quand les cartes sont empilées, après les classements sinon', async () => {
    const resize = stubPhone(true);
    const fixture = TestBed.createComponent(DashboardPage);
    await flushAll(fixture);
    const element = fixture.nativeElement as HTMLElement;
    const cards = () => [...element.querySelectorAll('p-card[aria-labelledby]')].map((card) => card.getAttribute('aria-labelledby')!.replace('titre-', ''));
    expect(cards()).toEqual(['activite', 'top-films', 'top-series', 'dernieres-lectures', 'repartition', 'applications', 'ajouts-films', 'ajouts-episodes']);
    expect(await axeViolations(element)).toEqual([]);

    resize(false);
    await fixture.whenStable();
    expect(cards()).toEqual(['activite', 'top-films', 'top-series', 'repartition', 'dernieres-lectures', 'applications', 'ajouts-films', 'ajouts-episodes']);
  });

  it('reprend la période mémorisée : 24 h glissantes, graphique par heure', async () => {
    localStorage.setItem(DASHBOARD_PERIOD_KEY, JSON.stringify({ preset: '24h' }));
    const fixture = TestBed.createComponent(DashboardPage);
    const requests = await flushAll(fixture);
    const overviewRequest = requests.find((r) => r.request.url === 'api/v1/stats/overview')!;
    expect(overviewRequest.request.params.get('since')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(overviewRequest.request.params.has('from')).toBe(false);
    const chartRequest = requests.find((r) => r.request.url === 'api/v1/stats/timeseries')!;
    expect(chartRequest.request.params.get('granularity')).toBe('hour');
    const pressed = (fixture.nativeElement as HTMLElement).querySelector('[role="button"][aria-pressed="true"]');
    expect(pressed?.textContent?.trim()).toBe('24 h');
  });

  it('applique la bibliothèque mémorisée à toutes les sections', async () => {
    const id = 'a1'.padEnd(32, '0');
    localStorage.setItem(DASHBOARD_LIBRARY_KEY, id);
    const fixture = TestBed.createComponent(DashboardPage);
    const requests = await flushAll(fixture);
    const filtered = requests.filter((r) => r.request.url !== 'api/v1/libraries');
    expect(filtered.length).toBe(9);
    for (const request of filtered) expect(request.request.params.get('libraryId')).toBe(id);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Films Animé');
    // Une seule bibliothèque : la répartition par bibliothèque n'a plus d'intérêt.
    expect([...element.querySelectorAll('h3')].map((title) => title.textContent)).not.toContain('Bibliothèques');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('pour « Tout », fait commencer le graphique au premier visionnage', async () => {
    localStorage.setItem(DASHBOARD_PERIOD_KEY, JSON.stringify({ preset: 'all' }));
    const fixture = TestBed.createComponent(DashboardPage);
    const requests = await flushAll(fixture);
    const chartRequest = requests.find((r) => r.request.url === 'api/v1/stats/timeseries')!;
    expect(chartRequest.request.params.get('granularity')).toBe('month');
    expect(chartRequest.request.params.get('from')).toBe('2026-11-10');
  });
});
