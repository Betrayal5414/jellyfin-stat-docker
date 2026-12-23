import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { HistoryFiltersResponse, LibraryListResponse } from '@contracts';
import { compare, heatmap, overview, timeseries } from '../../../../testing/report-fixtures';
import { axeViolations, provideTestOptimus, stubResizeObserver } from '../../../../testing/test-helpers';
import { REPORTS_PERIOD_KEY, ReportsPage } from './reports-page';

beforeAll(() => stubResizeObserver());

const libraries: LibraryListResponse = { period: overview.period, items: [] };
const filterValues: HistoryFiltersResponse = { users: [{ id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null }], clients: [], playMethods: [] };
const empty = { period: overview.period, items: [] };

describe('page Rapports', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ReportsPage], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function flush(fixture: ComponentFixture<ReportsPage>): Promise<TestRequest[]> {
    const requests: TestRequest[] = [];
    const answer = (url: string, body: object) => {
      for (const request of http.match((r) => r.url === `api/v1/${url}`)) {
        request.flush(body);
        requests.push(request);
      }
    };
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      answer('libraries', libraries);
      answer('history/filters', filterValues);
      answer('stats/overview', overview);
      answer('stats/timeseries', timeseries(['2026-11-01'], [3]));
      answer('stats/compare', compare);
      answer('stats/heatmap', heatmap);
      answer('stats/top-users', empty);
      answer('stats/genres', { ...empty, withoutGenre: { watchCount: 0, totalPlayMs: 0 } });
      answer('stats/top-clients', empty);
      answer('stats/play-methods', empty);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return requests;
  }

  it('ouvre sur l’évolution des 12 derniers mois, sans charger les autres onglets, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(ReportsPage);
    const requests = await flush(fixture);
    const element = fixture.nativeElement as HTMLElement;
    const urls = requests.map((r) => r.request.url);
    expect(urls).toContain('api/v1/stats/timeseries');
    expect(urls).not.toContain('api/v1/stats/compare');
    expect(urls).not.toContain('api/v1/stats/heatmap');
    expect(requests.find((r) => r.request.url === 'api/v1/stats/timeseries')?.request.params.get('granularity')).toBe('month');
    expect(element.querySelector('app-key-figures')?.textContent).toContain('10 h 00');
    expect([...element.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim())).toEqual(['Évolution', 'Comparaison', 'Habitudes', 'Répartitions']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ouvre l’onglet demandé par l’adresse', async () => {
    const fixture = TestBed.createComponent(ReportsPage);
    fixture.componentRef.setInput('onglet', 'comparaison');
    const requests = await flush(fixture);
    expect(requests.map((r) => r.request.url)).toContain('api/v1/stats/compare');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Comparaison');
  });

  it('charge un onglet à son ouverture, avec les filtres de la page', async () => {
    localStorage.setItem(REPORTS_PERIOD_KEY, JSON.stringify({ preset: '30d' }));
    const fixture = TestBed.createComponent(ReportsPage);
    await flush(fixture);
    const element = fixture.nativeElement as HTMLElement;
    [...element.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.textContent?.includes('Habitudes'))?.click();
    const requests = await flush(fixture);
    const heatmapRequest = requests.find((r) => r.request.url === 'api/v1/stats/heatmap');
    expect(heatmapRequest?.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(element.querySelector('app-report-habits')).not.toBeNull();
    expect(element.querySelector('app-report-evolution')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });
});
