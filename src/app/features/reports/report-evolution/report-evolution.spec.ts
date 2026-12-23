import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { ReportFilters } from '../../../interfaces/report-filters';
import { reportFilters, timeseries } from '../../../../testing/report-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ReportEvolution } from './report-evolution';

describe('onglet Évolution', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ReportEvolution], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function flush(fixture: ComponentFixture<ReportEvolution>): Promise<TestRequest[]> {
    const requests: TestRequest[] = [];
    for (let round = 0; round < 2; round += 1) {
      TestBed.tick();
      for (const request of http.match((r) => r.url === 'api/v1/stats/timeseries')) {
        request.flush(timeseries(['2026-11-01', '2026-11-02'], [1, 2]));
        requests.push(request);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return requests;
  }

  async function render(filters: ReportFilters, firstWatchedAt: string | null = null) {
    const fixture = TestBed.createComponent(ReportEvolution);
    fixture.componentRef.setInput('filters', filters);
    fixture.componentRef.setInput('firstWatchedAt', firstWatchedAt);
    const requests = await flush(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement, requests };
  }

  const buttons = (element: HTMLElement, label: string) =>
    [...element.querySelectorAll(`[aria-labelledby="${label}"] [role="button"], [aria-labelledby="${label}"] button`)].map((button) => button.textContent?.trim());

  it('propose les granularités de la période et transmet les filtres, sans violation AXE', async () => {
    const { element, requests } = await render(reportFilters({ userId: 'u1', mediaType: 'Episode' }));
    const params = requests[0]!.request.params;
    expect([params.get('granularity'), params.get('groupBy'), params.get('userId'), params.get('mediaType'), params.get('from')]).toEqual(['day', 'mediaType', 'u1', 'Episode', '2026-11-01']);
    // 30 jours : seuls les découpages utiles (3 à 400 barres) sont proposés ; « Auto » donne un jour par barre.
    expect(buttons(element, 'evolution-barres')).toEqual(['Auto', 'Jours', 'Semaines']);
    expect(element.textContent).not.toContain('Une barre par');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('pour « Tout », commence au premier visionnage et ne propose plus le jour au-delà de 1 000 jours', async () => {
    const { element, requests } = await render(reportFilters({ period: { from: null, to: null } }), '2020-01-15T12:00:00.000Z');
    const params = requests[0]!.request.params;
    // Plus de 80 mois : « Auto » passe à l'année (50 barres au plus) ; le jour n'est plus proposé.
    expect([params.get('from'), params.get('granularity')]).toEqual(['2020-01-15', 'year']);
    expect(buttons(element, 'evolution-barres')).toEqual(['Auto', 'Semaines', 'Mois', 'Années']);
  });

  it('affiche les trois regroupements sur la même page, chacun avec sa requête et son tableau', async () => {
    const { element, requests } = await render(reportFilters());
    expect(requests.map((request) => request.request.params.get('groupBy'))).toEqual(['mediaType', 'library', 'user']);
    expect([...element.querySelectorAll('.p-card-title[role="heading"]')].map((title) => title.textContent?.trim())).toEqual(['Films et séries', 'Bibliothèques', 'Utilisateurs']);
    expect([...element.querySelectorAll('.table-wrap')].map((region) => region.id)).toEqual(['tableau-evolution-media', 'tableau-evolution-libraries', 'tableau-evolution-users']);
    expect(buttons(element, 'evolution-mesure')).toEqual(['Temps', 'Visionnages', 'Mélangé']);
    expect(element.querySelector('[aria-labelledby="evolution-groupes"]')).toBeNull();
  });

  it('change la taille des barres des trois graphiques et mémorise la mesure', async () => {
    localStorage.clear();
    const { fixture, element } = await render(reportFilters());
    const click = (label: string, text: string) =>
      [...element.querySelectorAll<HTMLElement>(`[aria-labelledby="${label}"] [role="button"], [aria-labelledby="${label}"] button`)].find((button) => button.textContent?.trim() === text)?.click();
    click('evolution-barres', 'Semaines');
    const requests = await flush(fixture);
    expect(requests.map((request) => request.request.params.get('granularity'))).toEqual(['week', 'week', 'week']);
    expect(fixture.componentInstance.bars()).toBe('week');
    click('evolution-mesure', 'Visionnages');
    await fixture.whenStable();
    expect(localStorage.getItem('jfs-reports-evolution-measure')).toBe('count');
  });
});
