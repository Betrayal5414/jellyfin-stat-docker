import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LibraryListResponse, TopMediaResponse } from '@contracts';
import { NAV_ITEMS } from '../../../layout/navigation';
import { mediaRef, movieCatalog } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { CATALOG_MAX_PAGE_SIZE, CATALOG_SEARCH_DEBOUNCE_MS, CatalogPage, catalogColumns, catalogMeta, catalogPageSize, topVisible } from './catalog-page';

const MINUTE = 60_000;
const libraries: LibraryListResponse = { period: { from: null, to: null, since: null, timezone: 'Europe/Paris' }, items: [] };
const top: TopMediaResponse = {
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  items: [{ media: mediaRef(), watchCount: 3, totalPlayMs: 300 * MINUTE, completedCount: 2, userCount: 2, lastWatchedAt: null }],
};
const navItem = (path: string) => NAV_ITEMS.find((item) => item.path === path)!;

describe('grille du catalogue : rangées pleines', () => {
  it('déduit le nombre de colonnes de la largeur (8,5rem par colonne, 1rem entre elles)', () => {
    expect(catalogColumns(0, 16)).toBe(0);
    expect(catalogColumns(100, 16)).toBe(1);
    // 15 colonnes : 15 × 136 + 14 × 16 = 2 264 px.
    expect(catalogColumns(2264, 16)).toBe(15);
    expect(catalogColumns(2263, 16)).toBe(14);
  });

  it('donne des pages multiples du nombre de colonnes, proches de 24, sur deux rangées au moins', () => {
    expect(catalogPageSize(0)).toBe(24);
    expect(catalogPageSize(6)).toBe(24);
    expect(catalogPageSize(7)).toBe(28);
    expect(catalogPageSize(15)).toBe(30);
    expect(catalogPageSize(30)).toBe(60);
    for (let columns = 1; columns <= 60; columns++) {
      const size = catalogPageSize(columns);
      expect(size % columns).toBe(0);
      expect(size).toBeLessThanOrEqual(CATALOG_MAX_PAGE_SIZE);
    }
  });
});

describe('carrousel des plus regardés', () => {
  it('montre autant d’affiches que la largeur en permet (9,25rem chacune, 5rem de flèches), deux au moins', () => {
    expect(topVisible(0, 16)).toBe(6);
    expect(topVisible(300, 16)).toBe(2);
    expect(topVisible(80 + 6 * 148, 16)).toBe(6);
    expect(topVisible(80 + 6 * 148 - 1, 16)).toBe(5);
  });
});

describe('pages Films et Séries', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [CatalogPage], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function flush(fixture: ComponentFixture<CatalogPage>, total = 2): Promise<TestRequest[]> {
    const catalogRequests: TestRequest[] = [];
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/libraries')) request.flush(libraries);
      for (const request of http.match((r) => r.url === 'api/v1/stats/top-media')) request.flush(top);
      for (const request of http.match((r) => r.url === 'api/v1/items')) {
        request.flush(movieCatalog(total));
        catalogRequests.push(request);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return catalogRequests;
  }

  async function render(path = 'films', total = 2) {
    const fixture = TestBed.createComponent(CatalogPage);
    fixture.componentRef.setInput('navItem', navItem(path));
    const requests = await flush(fixture, total);
    return { fixture, element: fixture.nativeElement as HTMLElement, requests };
  }

  it('écrit les chiffres d’une vignette', () => {
    expect(catalogMeta({ watchCount: 0, totalPlayMs: 0 }, 'visionnage')).toBe('Aucun visionnage');
    expect(catalogMeta({ watchCount: 3, totalPlayMs: 300 * MINUTE }, 'épisode vu')).toBe('3 épisodes vus · 5 h 00');
  });

  it('affiche les plus regardés puis le catalogue des films, sans violation AXE', async () => {
    const { element, requests } = await render();
    expect(element.querySelector('h1')?.textContent).toBe('Films');
    const params = requests[0]!.request.params;
    expect([params.get('type'), params.get('sort'), params.get('offset'), params.get('includeDeleted'), params.has('q')]).toEqual(['Movie', 'added', '0', 'false', false]);
    // Les plus regardés : carrousel, rang lu avant chaque affiche.
    const top = element.querySelector('p-carousel');
    expect(top?.getAttribute('aria-label')).toBe('Carrousel des plus regardés');
    expect(element.querySelectorAll('p-carousel .slide app-media-card')).toHaveLength(1);
    expect(element.querySelector('p-carousel .slide .sr-only')?.textContent).toBe('1. ');
    // Une seule affiche : elle garde la largeur d'une colonne au lieu de s'étirer sur toute la ligne.
    expect(element.querySelector<HTMLElement>('p-carousel .p-carousel-item')?.style.flexGrow).toBe('0');
    expect(element.querySelector('p[aria-live="polite"]')?.textContent).toBe('2 films');
    const cards = [...element.querySelectorAll('.grid app-media-card')];
    expect(cards.map((card) => card.querySelector('h3')?.textContent?.trim())).toEqual(['Film un', 'Film supprimé']);
    expect(cards[0]?.textContent).toContain('3 visionnages · 5 h 00');
    // Média supprimé : affiche neutre, aucune image demandée (critère de la phase 16).
    expect(cards[1]?.querySelector('img')).toBeNull();
    expect(cards[1]?.textContent).toContain('Supprimé');
    expect(element.querySelector('p-paginator')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('demande les séries pour la page Séries', async () => {
    const { element, requests } = await render('series');
    expect(element.querySelector('h1')?.textContent).toBe('Séries');
    expect(requests[0]!.request.params.get('type')).toBe('Series');
  });

  it('recherche après une pause et revient à la première page', async () => {
    const { fixture, element } = await render('films', 60);
    [...element.querySelectorAll<HTMLButtonElement>('p-paginator button')].find((button) => button.textContent?.trim() === '2')?.click();
    let [request] = await flush(fixture, 60);
    expect(request?.request.params.get('offset')).toBe('24');

    const input = element.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'un';
    input.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, CATALOG_SEARCH_DEBOUNCE_MS + 50));
    [request] = await flush(fixture, 60);
    expect([request?.request.params.get('q'), request?.request.params.get('offset')]).toEqual(['un', '0']);
  });

  it('affiche les médias supprimés sur demande', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLInputElement>('#medias-supprimes')?.click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('includeDeleted')).toBe('true');
  });
});
