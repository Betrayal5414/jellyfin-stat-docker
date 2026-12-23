import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LibraryStatsResponse, StatsOverviewResponse } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { LIBRARY } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { LibraryDetailPage } from './library-detail-page';

const MINUTE = 60_000;
const period = { from: null, to: null, since: null, timezone: 'Europe/Paris' };
const profile = (itemCounts: Record<string, number>): LibraryStatsResponse => ({
  library: { id: LIBRARY, name: 'Séries Animé', collectionType: 'tvshows', isTracked: true, archived: true },
  itemCounts,
  sizeBytes: 1_200_000_000_000,
  timezone: 'Europe/Paris',
  totals: { watchCount: 8, totalPlayMs: 360 * MINUTE, completedCount: 6, userCount: 2, itemCount: 8, firstWatchedAt: '2026-09-01T18:00:00.000Z', lastWatchedAt: null },
  windows: [
    { key: 'today', watchCount: 0, totalPlayMs: 0 },
    { key: 'last7Days', watchCount: 2, totalPlayMs: 90 * MINUTE },
    { key: 'last30Days', watchCount: 5, totalPlayMs: 225 * MINUTE },
    { key: 'all', watchCount: 8, totalPlayMs: 360 * MINUTE },
  ],
});
const overview: StatsOverviewResponse = {
  period,
  totals: { watchCount: 5, totalPlayMs: 225 * MINUTE, completedCount: 4, userCount: 2, itemCount: 5, firstWatchedAt: '2026-11-01T18:00:00.000Z', lastWatchedAt: null },
  byMediaType: [],
  byLibrary: [],
};
const empty = { period, items: [] };

describe('fiche d’une bibliothèque', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [LibraryDetailPage], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(answerProfile: (request: TestRequest) => void) {
    const fixture = TestBed.createComponent(LibraryDetailPage);
    fixture.componentRef.setInput('id', LIBRARY);
    const requests: TestRequest[] = [];
    const answer = (url: string, body: object) => {
      for (const request of http.match((r) => r.url === `api/v1/${url}`)) {
        request.flush(body);
        requests.push(request);
      }
    };
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      for (const request of http.match(`api/v1/libraries/${LIBRARY}/stats`)) answerProfile(request);
      answer('stats/overview', overview);
      answer('stats/heatmap', { period, cells: [] });
      answer('stats/top-media', empty);
      answer('stats/top-users', empty);
      answer('stats/timeseries', { period, granularity: 'month', groupBy: 'mediaType', periods: [], series: [] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return { element: fixture.nativeElement as HTMLElement, requests };
  }

  it('présente la bibliothèque, son contenu et ses chiffres, sans violation AXE', async () => {
    const { element, requests } = await render((request) => request.flush(profile({ Series: 40, Season: 80, Episode: 900 })));
    expect(element.querySelector('h1')?.textContent).toBe('Séries Animé');
    expect(element.querySelector('.identity__meta')?.textContent).toBe('Séries · 40 séries · 900 épisodes · 1,2 To');
    expect(element.textContent).toContain('Archivée');
    const figures = [...element.querySelectorAll('app-key-figures p')].map((line) => line.textContent?.trim());
    // Pas de temps de visionnage (il répéterait « En bref ») : utilisateurs actifs en premier.
    expect(figures.slice(2, 4)).toEqual(['Utilisateurs actifs', '2']);
    expect(figures).toContain('Dernière lecture');
    expect(figures).not.toContain('Temps de visionnage');
    for (const request of requests) expect(request.request.params.get('libraryId')).toBe(LIBRARY);
    // Bibliothèque de séries : pas de classement de films.
    const types = requests.filter((r) => r.request.url === 'api/v1/stats/top-media').map((r) => r.request.params.get('type'));
    expect(types).toEqual(['Series']);
    expect([...element.querySelectorAll('[role="heading"], h2')].map((title) => title.textContent?.trim())).not.toContain('Films les plus regardés');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('annonce une bibliothèque introuvable, sans notification ni autre requête', async () => {
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const { element, requests } = await render((request) =>
      request.flush({ error: { code: 'NOT_FOUND', message: 'Bibliothèque introuvable.' } }, { status: 404, statusText: 'Not Found' }),
    );
    expect(element.querySelector('h1')?.textContent).toBe('Bibliothèque introuvable');
    expect(requests).toHaveLength(0);
    expect(add).not.toHaveBeenCalled();
  });
});
