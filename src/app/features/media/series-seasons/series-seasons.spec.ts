import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { HistoryWatchListResponse, SeasonEntryDto } from '@contracts';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { seriesEpisodes } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus, stubPhone, stubResizeObserver } from '../../../../testing/test-helpers';
import { SeriesSeasons, seasonSummary } from './series-seasons';

beforeAll(() => stubResizeObserver());

describe('SeriesSeasons', () => {
  const SERIES = 'd1'.padEnd(32, '0');

  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [SeriesSeasons],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    }),
  );

  afterEach(() => vi.unstubAllGlobals());

  async function render(seasons: SeasonEntryDto[]) {
    const fixture = TestBed.createComponent(SeriesSeasons);
    fixture.componentRef.setInput('seasons', seasons);
    fixture.componentRef.setInput('seriesId', SERIES);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('compte les épisodes vus d’une saison, sans les épisodes supprimés jamais vus', () => {
    const [season] = seriesEpisodes().seasons;
    expect(seasonSummary(season!)).toBe('2 / 3 épisodes vus');
    season!.episodes[2]!.archived = true;
    expect(seasonSummary(season!)).toBe('2 / 2 épisodes vus');
  });

  it('présente chaque saison en onglet avec ses épisodes, sans violation AXE', async () => {
    const element = await render(seriesEpisodes().seasons);
    expect(element.querySelector('[role="tab"]')?.textContent?.trim()).toBe('Saison 1');
    // Première colonne : bouton pour déplier les visionnages (épisodes vus seulement).
    const rows = [...element.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].slice(1).map((cell) => cell.textContent?.trim()));
    expect(rows.map((row) => [row[0], row[1], row[2], row[3], row[4]])).toEqual([
      ['1', 'Épisode 1', '45:00', '1', '45 min'],
      ['2', 'Épisode 2', '45:00', '1', '45 min'],
      ['3', 'Épisode 3', '45:00', '0', '—'],
    ]);
    expect(rows[2]?.[5]).toBe('Jamais');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('mène à la fiche de chaque épisode', async () => {
    const element = await render(seriesEpisodes().seasons);
    const [episode] = seriesEpisodes().seasons[0]!.episodes;
    expect(element.querySelector('tbody a')?.getAttribute('href')).toBe(`/series/${SERIES}/episodes/${episode!.id}`);
    // Un épisode jamais vu n'a rien à déplier.
    expect(element.querySelectorAll('tbody button[aria-label^="Afficher les visionnages"]')).toHaveLength(2);
  });

  it('déplie un épisode vu sur ses visionnages, chargés à l’ouverture', async () => {
    const element = await render(seriesEpisodes().seasons);
    const http = TestBed.inject(HttpTestingController);
    http.expectNone((request) => request.url === 'api/v1/history/watches');
    const [episode] = seriesEpisodes().seasons[0]!.episodes;
    element.querySelector<HTMLButtonElement>('tbody button[aria-label^="Afficher les visionnages"]')!.click();
    // Rendu sans attendre la stabilité : elle attendrait la réponse à la requête.
    TestBed.tick();
    const request = http.expectOne((r) => r.url === 'api/v1/history/watches');
    expect(request.request.params.get('itemId')).toBe(episode!.id);
    expect(request.request.params.get('includeShort')).toBe('false');
    const response: HistoryWatchListResponse = { total: 1, items: [historyWatch([playbackSession()])] };
    request.flush(response);
    await TestBed.inject(ApplicationRef).whenStable();
    // Une ligne par visionnage, sans le titre de l'épisode répété : l'utilisateur en tête.
    const watch = element.querySelector('.session__title');
    expect(watch?.textContent?.trim()).toBe(playbackSession().user.name);
    expect(element.querySelector('.session app-poster')).toBeNull();
    http.verify();
  });

  it('téléphone et tablette : une liste, avec le lien vers la fiche et les visionnages à déplier', async () => {
    stubPhone(true);
    const element = await render(seriesEpisodes().seasons);
    expect(element.querySelector('table')).toBeNull();
    const rows = [...element.querySelectorAll('[role="tabpanel"] li')];
    const texts = rows.map((row) => row.textContent?.replace(/\s+/g, ' ').trim());
    expect(texts[0]).toMatch(/^1 ?Épisode 1 ?45:00 · 1 visionnage · 45 min ?Dernière lecture /);
    expect(texts[2]).toMatch(/^3 ?Épisode 3 ?45:00 · Jamais vu$/);
    const [episode] = seriesEpisodes().seasons[0]!.episodes;
    expect(rows[0]?.querySelector('a')?.getAttribute('href')).toBe(`/series/${SERIES}/episodes/${episode!.id}`);
    expect(rows[2]?.querySelector('button')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);

    const http = TestBed.inject(HttpTestingController);
    rows[0]!.querySelector<HTMLButtonElement>('button')!.click();
    TestBed.tick();
    http.expectOne((request) => request.url === 'api/v1/history/watches').flush({ total: 1, items: [historyWatch([playbackSession()])] });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(rows[0]?.querySelector('.session__title')?.textContent?.trim()).toBe(playbackSession().user.name);
    expect(rows[0]?.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
    http.verify();
  });

  it('ouvre la dernière saison regardée', async () => {
    const seasons = seriesEpisodes().seasons;
    const unwatched = { ...seasons[0]!, id: 'd3'.padEnd(32, '0'), name: 'Saison 2', indexNumber: 2, episodes: seasons[0]!.episodes.map((episode) => ({ ...episode, id: episode.id + 'x', watchCount: 0 })) };
    const watched = { ...seasons[0]!, id: 'd4'.padEnd(32, '0'), name: 'Saison 3', indexNumber: 3 };
    const element = await render([seasons[0]!, unwatched, watched].map((season, index) => (index === 0 ? { ...season, episodes: season.episodes.map((episode) => ({ ...episode, watchCount: 0 })) } : season)));
    expect(element.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Saison 3');
  });

  it('annonce une série sans épisode', async () => {
    expect((await render([])).textContent).toContain('Aucun épisode connu');
  });
});
