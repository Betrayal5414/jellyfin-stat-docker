import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LibraryListResponse } from '@contracts';
import { LIBRARY, library } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { displayedLibraries, libraryContent, libraryType } from '../library-format';
import { LIBRARIES_PERIOD_KEY, LibrariesPage } from './libraries-page';

const response: LibraryListResponse = {
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  items: [
    library({ id: 'a9'.padEnd(32, '0'), name: 'Anciennes', archived: true, watchCount: 0, totalPlayMs: 0, userCount: 0, lastWatchedAt: null, itemCounts: {}, sizeBytes: 0 }),
    library({ id: 'a7'.padEnd(32, '0'), name: 'Annonces', isTracked: false, watchCount: 0, totalPlayMs: 0, userCount: 0, lastWatchedAt: null, itemCounts: {}, sizeBytes: 0 }),
    // Dernière lecture il y a 3 jours, quel que soit le jour du test (« il y a 3 jours »).
    library({ lastWatchedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }),
    library({ id: 'a8'.padEnd(32, '0'), name: 'Playlists', collectionType: 'playlists' }),
    library({ id: 'a6'.padEnd(32, '0'), name: 'Livres', collectionType: 'books', itemCounts: {}, sizeBytes: 0 }),
    library({
      id: 'a2'.padEnd(32, '0'), name: 'Séries', collectionType: 'tvshows', primaryImageTag: 'abc123', lastWatchedTitle: 'Rick et Morty',
      itemCounts: { Series: 125, Season: 272, Episode: 3180 }, sizeBytes: 2_500_000_000_000,
    }),
  ],
};

describe('page Bibliothèques', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [LibrariesPage], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render() {
    const fixture = TestBed.createComponent(LibrariesPage);
    TestBed.tick();
    const request = http.expectOne((r) => r.url === 'api/v1/libraries');
    request.flush(response);
    await fixture.whenStable();
    return { element: fixture.nativeElement as HTMLElement, request };
  }

  it('écrit le type et le contenu, écarte les non suivies, les supprimées de Jellyfin et les non prises en charge', () => {
    expect(libraryType('tvshows')).toEqual({ label: 'Séries', icon: 'ti ti-device-tv' });
    expect(libraryType(null).label).toBe('Autre');
    expect(libraryContent({ Series: 125, Season: 272, Episode: 3180 })).toBe('125 séries · 3 180 épisodes');
    expect(libraryContent({ Other: 12 })).toBe('12 éléments');
    expect(libraryContent({})).toBe('Vide');
    expect(displayedLibraries(response.items).map((item) => item.name)).toEqual(['Films', 'Séries']);
  });

  it('présente une ligne par bibliothèque avec ses chiffres de la période, sans violation AXE', async () => {
    const { element, request } = await render();
    expect(request.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(element.querySelector('p[aria-live="polite"]')?.textContent).toBe('2 bibliothèques · 4,7 To');
    const rows = [...element.querySelectorAll('li.library')];
    expect(rows.map((row) => row.querySelector('[role="heading"]')?.textContent?.trim())).toEqual(['Films', 'Séries']);
    expect(rows[0]?.querySelector('a')?.getAttribute('href')).toBe(`/bibliotheques/${LIBRARY}`);
    // Sous le nom : le contenu de la bibliothèque.
    expect(rows[0]?.querySelector('.p-card-subtitle')?.textContent?.trim()).toBe('551 films');
    // Temps regardé et sa part (10 h sur les 20 h regardées dans les deux bibliothèques affichées).
    expect(rows[0]?.textContent).toContain('10 h 00');
    expect(rows[0]?.textContent).toContain('50 % du temps regardé');
    expect(rows[0]?.querySelector('p-progressbar')).not.toBeNull();
    // Pastilles, chacune nommée pour les lecteurs d'écran.
    const facts = [...rows[0]!.querySelectorAll('ul li')].map((fact) => fact.textContent?.replace(/\s+/g, ' ').trim());
    expect(facts).toEqual(['Visionnages : 12 visionnages', 'Utilisateurs : 3 utilisateurs', 'Durée du contenu : 41 j 16 h de contenu', 'Taille : 2,2 To']);
    // Dernière lecture : libellé et temps écoulé, puis le titre (entier dans sa bulle d'aide).
    const last = rows[0]!.querySelector('.library__last');
    expect(last?.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Dernière lecture : · il y a 3 jours');
    expect(last?.querySelector('[title]')?.textContent?.trim()).toBe('Film un');
    expect(last?.querySelector('[title]')?.getAttribute('title')).toBe('Film un');
    expect(rows[1]?.textContent).toContain('Rick et Morty');
    expect(rows[1]?.querySelector('[role="heading"]')?.getAttribute('aria-level')).toBe('2');
    // Image Jellyfin de la bibliothèque si elle en a une, sinon l'icône de son type.
    expect(rows[0]?.querySelector('img')).toBeNull();
    expect(rows[0]?.querySelector('.library__fallback .ti-movie')).not.toBeNull();
    expect(rows[1]?.querySelector('img')?.getAttribute('src')).toContain(`images/items/${'a2'.padEnd(32, '0')}/Primary`);
    expect(rows[1]?.querySelector('img')?.getAttribute('src')).toContain('tag=abc123');
    expect(element.textContent).not.toContain('Anciennes');
    expect(element.textContent).not.toContain('Annonces');
    expect(element.textContent).not.toContain('Livres');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('reprend la période mémorisée', async () => {
    localStorage.setItem(LIBRARIES_PERIOD_KEY, JSON.stringify({ preset: 'all' }));
    const { request } = await render();
    expect(request.request.params.keys()).toEqual([]);
  });
});
