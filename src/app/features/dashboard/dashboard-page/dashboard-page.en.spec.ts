import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { StatsOverviewResponse, TopMediaResponse } from '@contracts';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';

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
    { libraryId: 'a1'.padEnd(32, '0'), name: 'Cinema', watchCount: 3, totalPlayMs: 261 * MINUTE },
    { libraryId: null, name: 'Unknown library', watchCount: 2, totalPlayMs: 75 * MINUTE },
  ],
};
const movie = { id: 'c1'.padEnd(32, '0'), name: 'Arrival', type: 'Movie', seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: 2016, primaryImageTag: null, primaryBlurhash: null, isPlaceholder: false, archived: false };
const topMovies: TopMediaResponse = { period, items: [{ media: movie, watchCount: 2, totalPlayMs: 222 * MINUTE, completedCount: 1, userCount: 1, lastWatchedAt: null }] };

describe('tableau de bord en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  async function render() {
    const { DashboardPage } = await import('./dashboard-page');
    const { provideTestOptimus } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus(OPTIMUS_EN)],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DashboardPage);
    const answers: Record<string, object> = {
      'stats/overview': overview,
      'stats/top-media': topMovies,
      'stats/play-methods': { period, items: [{ key: 'DirectPlay', sessionCount: 3, totalPlayMs: 200 * MINUTE, userCount: 2 }] },
      'stats/top-clients': { period, items: [{ key: 'Jellyfin Web', sessionCount: 3, totalPlayMs: 200 * MINUTE, userCount: 2 }] },
      'history/watches': { total: 0, items: [] },
      'items/recently-added': { items: [] },
      'stats/timeseries': { period, granularity: 'day', groupBy: 'mediaType', periods: ['2026-11-22'], series: [{ key: 'Movie', label: 'Movies', values: [{ watchCount: 2, totalPlayMs: 201 * MINUTE }] }] },
      libraries: { period, items: [] },
    };
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      for (const [path, body] of Object.entries(answers)) {
        for (const request of http.match((r) => r.url === `api/v1/${path}`)) request.flush(body);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return { element: fixture.nativeElement as HTMLElement, axeViolations: (await import('../../../../testing/test-helpers')).axeViolations };
  }

  it('n’affiche plus aucun texte français, sans violation AXE', async () => {
    const { element, axeViolations } = await render();
    expect(element.querySelector('h1')?.textContent?.trim()).toBe('Dashboard');
    expect(element.textContent).toContain('Watch time');
    expect(element.textContent).toContain('2 watches');
    expectNoFrench(element);
    expect(await axeViolations(element)).toEqual([]);
  });
});
