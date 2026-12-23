import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { HistoryWatchListResponse } from '@contracts';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { EPISODE_WATCH_LIMIT, EpisodeWatches } from './episode-watches';

describe('EpisodeWatches', () => {
  const EPISODE = 'e1'.padEnd(32, '0');

  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [EpisodeWatches],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    }),
  );

  async function render(response: HistoryWatchListResponse) {
    const fixture = TestBed.createComponent(EpisodeWatches);
    fixture.componentRef.setInput('episodeId', EPISODE);
    // Rendu sans attendre la stabilité : elle attendrait la réponse à la requête.
    TestBed.tick();
    const request = TestBed.inject(HttpTestingController).expectOne((r) => r.url === 'api/v1/history/watches');
    request.flush(response);
    await fixture.whenStable();
    return { element: fixture.nativeElement as HTMLElement, request };
  }

  it('liste les visionnages de l’épisode, sans les lectures courtes, sans violation AXE', async () => {
    const { element, request } = await render({ total: 1, items: [historyWatch([playbackSession()])] });
    expect(request.request.params.get('itemId')).toBe(EPISODE);
    expect(request.request.params.get('includeShort')).toBe('false');
    expect(request.request.params.get('limit')).toBe(String(EPISODE_WATCH_LIMIT));
    expect(element.querySelectorAll('.session')).toHaveLength(1);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('signale les visionnages plus anciens, gardés dans l’historique', async () => {
    const { element } = await render({ total: 25, items: [historyWatch([playbackSession()])] });
    expect(element.textContent).toContain('1 visionnages les plus récents sur 25');
  });
});
