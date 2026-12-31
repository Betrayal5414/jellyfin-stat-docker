import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LibraryListResponse, UnwatchedMediaResponse } from '@contracts';
import { SERIES, library, mediaRef } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { UnwatchedPage, unwatchedDetails } from './unwatched-page';

const GB = 1_000_000_000;
const libraries: LibraryListResponse = {
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  items: [library({ watchCount: 0 })],
};
const response = (total = 2): UnwatchedMediaResponse => ({
  total,
  summary: { movieCount: 1, seriesCount: 1, sizeBytes: 90 * GB, largestSizeBytes: 60 * GB, scopeSizeBytes: 1000 * GB },
  items: [
    { media: mediaRef({ id: SERIES, name: 'Série', type: 'Series', productionYear: 2011 }), libraryName: 'Séries', seasonCount: 6, sizeBytes: 60 * GB, dateCreated: '2024-02-10T12:00:00.000Z', lastWatchedAt: null },
    { media: mediaRef(), libraryName: 'Films', seasonCount: null, sizeBytes: 30 * GB, dateCreated: null, lastWatchedAt: '2024-05-10T12:00:00.000Z' },
  ],
});

describe('page Médias non regardés', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [UnwatchedPage], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    http.verify();
  });

  async function flush(fixture: ComponentFixture<UnwatchedPage>, body = response()): Promise<TestRequest[]> {
    const requests: TestRequest[] = [];
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/libraries')) request.flush(libraries);
      for (const request of http.match((r) => r.url === 'api/v1/items/unwatched')) {
        request.flush(body);
        requests.push(request);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return requests;
  }

  async function render(body = response()) {
    const fixture = TestBed.createComponent(UnwatchedPage);
    const requests = await flush(fixture, body);
    return { fixture, element: fixture.nativeElement as HTMLElement, requests };
  }

  const params = (request: TestRequest | undefined) => Object.fromEntries((request?.request.params.keys() ?? []).map((key) => [key, request?.request.params.get(key)]));

  it('décrit un film et une série', () => {
    expect(unwatchedDetails({ media: mediaRef({ productionYear: 2019 }), seasonCount: null })).toBe('2019 · Film');
    expect(unwatchedDetails({ media: mediaRef({ type: 'Series', productionYear: null }), seasonCount: 1 })).toBe('1 saison');
    expect(unwatchedDetails({ media: mediaRef({ type: 'Series', productionYear: 2011 }), seasonCount: 0 })).toBe('2011 · Série');
  });

  it('demande les médias jamais regardés, ajoutés depuis plus de 3 mois, et affiche résumé et tableau, sans violation AXE', async () => {
    const { element, requests } = await render();
    expect(requests).toHaveLength(1);
    expect(params(requests[0])).toEqual({ unwatchedMonths: '0', addedMonths: '3', sort: 'size', order: 'desc', limit: '25', offset: '0' });
    expect(element.querySelector('h1')?.textContent).toBe('Médias non regardés');
    expect(element.querySelector('app-percent-ring [role="img"]')?.getAttribute('aria-label')).toBe('9 % de la place occupée');
    expect(element.textContent).toContain('90 Go');
    expect(element.querySelector('p[aria-live="polite"]')?.textContent).toBe('2 médias');
    const rows = [...element.querySelectorAll('p-table tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector('a')?.getAttribute('href')).toBe(`/series/${SERIES}`);
    expect(rows[0]?.textContent).toContain('2011 · 6 saisons · Séries');
    expect(rows[0]?.textContent).toContain('Jamais');
    expect(rows[1]?.querySelector('a')?.getAttribute('href')).toBe(`/films/${mediaRef().id}`);
    expect(rows[1]?.textContent).toContain('mai 2024');
    expect(element.querySelector('p-paginator')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('trie par colonne, change de page, et revient à la première page quand un filtre change', async () => {
    const { fixture, element } = await render(response(60));
    [...element.querySelectorAll<HTMLButtonElement>('p-paginator button')].find((button) => button.textContent?.trim() === '2')?.click();
    let [request] = await flush(fixture, response(60));
    expect(params(request)['offset']).toBe('25');

    element.querySelector<HTMLElement>('th[pSortableColumn="added"], th')?.click();
    [request] = await flush(fixture, response(60));
    expect(params(request)).toMatchObject({ sort: 'title', order: 'asc', offset: '0' });

    [...element.querySelectorAll<HTMLElement>('p-selectbutton [role="button"], p-selectbutton button')].find((button) => button.textContent?.trim() === 'Films')?.click();
    [request] = await flush(fixture, response(60));
    expect(params(request)).toMatchObject({ type: 'Movie', offset: '0' });
    expect(localStorage.getItem('jfs-unwatched-type')).toBe('Movie');
  });

  it('reprend les filtres mémorisés et annonce une liste vide', async () => {
    localStorage.setItem('jfs-unwatched-since', '12');
    localStorage.setItem('jfs-unwatched-added', '0');
    const empty = response(0);
    const { element, requests } = await render({ ...empty, items: [], summary: { movieCount: 0, seriesCount: 0, sizeBytes: 0, largestSizeBytes: 0, scopeSizeBytes: 0 } });
    expect(params(requests[0])).toMatchObject({ unwatchedMonths: '12', addedMonths: '0' });
    expect(element.querySelector('p-table tbody')?.textContent).toContain('Aucun média ne correspond à ces filtres.');
  });

  it('dit pourquoi la liste manque quand le serveur ne répond pas, au lieu d’annoncer une liste vide', async () => {
    const fixture = TestBed.createComponent(UnwatchedPage);
    TestBed.tick();
    for (const request of http.match('api/v1/libraries')) request.flush(libraries);
    http.expectOne((r) => r.url === 'api/v1/items/unwatched').flush(null, { status: 500, statusText: 'Erreur' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Impossible d’afficher les médias');
    expect(element.textContent).not.toContain('Aucun média ne correspond');
  });

  it('remplace le tableau par une liste sur téléphone et tablette, sans violation AXE', async () => {
    stubPhone(true);
    const { element } = await render();
    expect(element.querySelector('p-table')).toBeNull();
    const lines = [...element.querySelectorAll('ul > li')].filter((line) => line.querySelector('app-poster'));
    expect(lines).toHaveLength(2);
    expect(lines[0]?.textContent).toMatch(/Jamais vu\s+· ajouté févr\. 2024/);
    expect(lines[0]?.textContent).toContain('60 Go');
    expect(await axeViolations(element)).toEqual([]);
  });
});
