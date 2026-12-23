import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { ReportFilters } from '../../../interfaces/report-filters';
import { compare, reportFilters, timeseries } from '../../../../testing/report-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ReportComparison, changeLabel, rangeLabel } from './report-comparison';

describe('onglet Comparaison', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ReportComparison], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function flush(fixture: ComponentFixture<ReportComparison>): Promise<TestRequest[]> {
    const requests: TestRequest[] = [];
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match((r) => r.url === 'api/v1/stats/compare')) {
        request.flush(compare);
        requests.push(request);
      }
      for (const request of http.match((r) => r.url === 'api/v1/stats/timeseries')) {
        request.flush(timeseries(['2026-11-01', '2026-11-02'], [1, 2], 'none'));
        requests.push(request);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return requests;
  }

  async function render(filters: ReportFilters) {
    const fixture = TestBed.createComponent(ReportComparison);
    fixture.componentRef.setInput('filters', filters);
    const requests = await flush(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement, requests };
  }

  it('écrit une période en dates courtes, l’année répétée si elle change', () => {
    expect([rangeLabel('2026-11-22', '2026-12-21'), rangeLabel('2025-12-15', '2026-01-14')]).toEqual(['du 22/11 au 21/12/2026', 'du 15/12/2025 au 14/01/2026']);
  });

  it('écrit l’évolution en clair', () => {
    expect([changeLabel(12.5, 9), changeLabel(-50, 1), changeLabel(0, 3), changeLabel(null, 4), changeLabel(null, 0)]).toEqual(['+12,5 %', '−50 %', 'stable', 'nouveau', '—']);
  });

  it('compare à la période précédente et superpose les deux courbes, sans violation AXE', async () => {
    const { element, requests } = await render(reportFilters({ libraryId: 'l1' }));
    const compareRequest = requests.find((r) => r.request.url === 'api/v1/stats/compare')!;
    expect([compareRequest.request.params.get('from'), compareRequest.request.params.get('to'), compareRequest.request.params.get('libraryId')]).toEqual(['2026-11-01', '2026-11-30', 'l1']);
    expect(compareRequest.request.params.has('previousFrom')).toBe(false);
    // Les deux courbes : mêmes filtres, mêmes granularités, une période chacune.
    const curves = requests.filter((r) => r.request.url === 'api/v1/stats/timeseries').map((r) => [r.request.params.get('from'), r.request.params.get('granularity'), r.request.params.get('libraryId')]);
    expect(curves).toEqual([
      ['2026-11-01', 'day', 'l1'],
      ['2026-10-02', 'day', 'l1'],
    ]);
    // Dates des deux périodes en sous-titre du graphique, plus de phrase au-dessus des tuiles.
    expect(element.querySelector('.p-card-subtitle .periods')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Période du 01/11 au 30/11/2026 Référence du 02/10 au 31/10/2026');
    expect(element.textContent).not.toContain('Un point par');
    const tiles = [...element.querySelectorAll('.tiles li')].map((tile) => [...tile.querySelectorAll('p')].map((line) => line.textContent?.replace(/\s+/g, ' ').trim()));
    expect(tiles[0]).toEqual(['Temps de visionnage', '10 h 00', '+25 % (avant : 8 h 00)']);
    expect(tiles[3]).toEqual(['Utilisateurs actifs', '3', 'stable (avant : 3)']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('demande une période datée pour « 24 h » et « Tout », sans requête', async () => {
    const { element, requests } = await render(reportFilters({ period: { from: null, to: null } }));
    expect(requests).toHaveLength(0);
    expect(element.textContent).toContain('Choisissez une période datée');
  });

  it('accepte une période de référence choisie librement', async () => {
    const { fixture, element } = await render(reportFilters());
    element.querySelector<HTMLInputElement>('#reference-libre')?.click();
    await fixture.whenStable();
    expect(element.textContent).toContain('Choisissez les deux dates de la période de référence.');
    (fixture.componentInstance as unknown as { referenceDates: { set(value: Date[]): void } }).referenceDates.set([new Date(2025, 10, 1), new Date(2025, 10, 30)]);
    const [request] = await flush(fixture);
    expect([request?.request.params.get('previousFrom'), request?.request.params.get('previousTo')]).toEqual(['2025-11-01', '2025-11-30']);
  });
});
