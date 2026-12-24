import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ItemDetailResponse, StatsOverviewResponse, TimeseriesResponse, TopUsersResponse } from '@contracts';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';
import { MOVIE, mediaRef, movieDetail } from '../../../../testing/media-fixtures';

const MINUTE = 60_000;
const period = { from: '2026-10-26', to: '2026-11-24', since: null, timezone: 'Europe/Paris' };
const film: ItemDetailResponse = {
  ...movieDetail(),
  media: mediaRef({ name: 'Arrival', productionYear: 2016 }),
  officialRating: 'PG-13',
  genres: ['Drama'],
  library: { id: 'a1'.padEnd(32, '0'), name: 'Cinema' },
  file: {
    ...movieDetail().file!,
    fileName: 'Arrival (2016).mkv',
    streams: [
      { type: 'Video', title: '1080p HEVC SDR', language: null, codec: 'hevc', isDefault: true, isExternal: false, videoRange: 'SDR', channels: null },
      { type: 'Audio', title: 'English - AAC - 5.1', language: 'eng', codec: 'aac', isDefault: true, isExternal: false, videoRange: null, channels: 6 },
      { type: 'Subtitle', title: 'English - SUBRIP', language: 'eng', codec: 'subrip', isDefault: false, isExternal: true, videoRange: null, channels: null },
    ],
  },
};
const totals = { watchCount: 3, totalPlayMs: 300 * MINUTE, completedCount: 2, userCount: 2, itemCount: 1, firstWatchedAt: '2026-11-01T18:00:00.000Z', lastWatchedAt: '2026-11-21T20:51:00.000Z' };
const overview: StatsOverviewResponse = { period, totals, byMediaType: [], byLibrary: [] };
const viewers: TopUsersResponse = {
  period,
  items: [{ user: { id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null, archived: false }, watchCount: 2, totalPlayMs: 222 * MINUTE, completedCount: 2, itemCount: 1, lastWatchedAt: null }],
};
const timeseries: TimeseriesResponse = { period, granularity: 'day', groupBy: 'mediaType', periods: ['2026-11-21'], series: [{ key: 'Movie', label: 'Films', values: [{ watchCount: 1, totalPlayMs: 111 * MINUTE }] }] };
const stats = {
  media: film.media,
  timezone: 'Europe/Paris',
  totals,
  windows: [
    { key: 'today', watchCount: 0, totalPlayMs: 0 },
    { key: 'last7Days', watchCount: 1, totalPlayMs: 111 * MINUTE },
    { key: 'last30Days', watchCount: 3, totalPlayMs: 300 * MINUTE },
    { key: 'all', watchCount: 4, totalPlayMs: 400 * MINUTE },
  ],
};
const episode = { id: 'e1'.padEnd(32, '0'), name: 'Arrival', type: 'Movie', indexNumber: null, parentIndexNumber: null, deleted: false };

describe('fiche d’un film en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('affiche la fiche sans texte français, sans violation AXE', async () => {
    const { MediaDetailPage } = await import('./media-detail-page');
    const { provideTestOptimus, stubResizeObserver, axeViolations } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    stubResizeObserver();
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [MediaDetailPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus(OPTIMUS_EN)],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(MediaDetailPage);
    fixture.componentRef.setInput('id', MOVIE);
    const answers: Record<string, object> = {
      [`items/${MOVIE}`]: film,
      [`items/${MOVIE}/stats`]: stats,
      'stats/overview': overview,
      'stats/top-users': viewers,
      'history/watches': { total: 1, items: [historyWatch([playbackSession({ item: episode, series: null, device: { id: 'device-1', name: 'Lounge' } })])] },
      'stats/timeseries': timeseries,
    };
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      for (const [url, body] of Object.entries(answers)) for (const request of http.match((r) => r.url === `api/v1/${url}`)) request.flush(body);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toBe('Arrival');
    expect(element.querySelector('a[href="/films"]')?.textContent).toContain('Back to films');
    const figures = [...element.querySelectorAll('app-key-figures p')].map((line) => line.textContent?.trim());
    expect(figures.slice(0, 4)).toEqual(['Watches', '3', 'Viewers', '2']);
    expect(element.textContent).toContain('Last 7 days');
    expect(element.querySelector('app-media-file')?.textContent).toContain('Arrival (2016).mkv');
    expectNoFrench(element, ['Arrival', 'Alice', 'Lounge', 'Jellyfin Web', 'Cinema', 'Drama']);
    expect(await axeViolations(element)).toEqual([]);
    http.verify();
  }, 20_000);
});
