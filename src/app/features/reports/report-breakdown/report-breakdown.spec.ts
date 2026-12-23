import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { TopUsersResponse } from '@contracts';
import { overview, reportFilters } from '../../../../testing/report-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ThemeService } from '../../../core/theme/theme.service';
import { ReportBreakdown } from './report-breakdown';

const MINUTE = 60_000;
const user = (name: string, watchCount: number, minutes: number) => ({
  user: { id: name.padEnd(32, '0'), name, primaryImageTag: null, archived: false },
  watchCount,
  totalPlayMs: minutes * MINUTE,
  completedCount: 0,
  itemCount: watchCount,
  lastWatchedAt: null,
});
// Dix utilisateurs : les cinq premiers gardés, les cinq derniers regroupés sous « Autres (5) ».
const users: TopUsersResponse = {
  period: overview.period,
  items: [user('Alice', 1, 300), ...['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((name) => user(name, 1, 30)), user('Zoé', 1, 60)],
};

describe('onglet Répartitions', () => {
  beforeEach(() => {
    localStorage.removeItem('jfs-share-measure');
    TestBed.configureTestingModule({ imports: [ReportBreakdown], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
  });

  async function render() {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReportBreakdown);
    fixture.componentRef.setInput('filters', reportFilters({ mediaType: 'Movie' }));
    fixture.componentRef.setInput('overview', overview);
    TestBed.tick();
    const requests = [
      http.expectOne((r) => r.url === 'api/v1/stats/top-users'),
      http.expectOne((r) => r.url === 'api/v1/stats/top-clients'),
      http.expectOne((r) => r.url === 'api/v1/stats/play-methods'),
    ];
    for (const request of requests) expect(request.request.params.get('mediaType')).toBe('Movie');
    requests[0]!.flush(users);
    requests[1]!.flush({ period: overview.period, items: [{ key: 'Jellyfin Web', sessionCount: 4, totalPlayMs: 200 * MINUTE, userCount: 1 }] });
    requests[2]!.flush({
      period: overview.period,
      items: [
        { key: 'DirectPlay', sessionCount: 1, totalPlayMs: 300 * MINUTE, userCount: 1 },
        { key: 'Transcode', sessionCount: 3, totalPlayMs: 100 * MINUTE, userCount: 1 },
      ],
    });
    await fixture.whenStable();
    http.verify();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const legend = (element: HTMLElement, id: string) =>
    [...element.querySelectorAll(`[aria-labelledby="${id}"] .legend__row`)].map((row) =>
      [row.querySelector('.legend__label'), row.querySelector('.legend__percent')].map((part) => part?.textContent?.trim()).join(' '),
    );

  it('répartit en temps par défaut, en barres empilées, sans violation AXE', async () => {
    const { element } = await render();
    // Utilisateurs : cinq gardés, le reste regroupé (Zoé, 60 min, passe avant les 30 min).
    expect(legend(element, 'titre-par-utilisateur')).toEqual(['Alice 50 %', 'Zoé 10 %', 'B 5 %', 'C 5 %', 'D 5 %', 'Autres (5) 25 %']);
    expect(legend(element, 'titre-par-methode')).toEqual(['Directe 75 %', 'Transcodage 25 %']);
    // Plus de classement des genres.
    expect(element.querySelector('[aria-labelledby="titre-par-genre"]')).toBeNull();
    expect(element.textContent).toContain('% du temps de visionnage');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('suit la mesure « Nombre » réglée dans Apparence : parts, tri et base recalculés', async () => {
    const { fixture, element } = await render();
    expect(element.querySelector('app-share-measure-picker')).toBeNull();
    TestBed.inject(ThemeService).shareMeasure.set('count');
    await fixture.whenStable();
    expect(legend(element, 'titre-par-methode')).toEqual(['Transcodage 75 %', 'Directe 25 %']);
    expect(element.textContent).toContain('% des lectures');
    expect(element.textContent).toContain('% des visionnages');
  });
});
