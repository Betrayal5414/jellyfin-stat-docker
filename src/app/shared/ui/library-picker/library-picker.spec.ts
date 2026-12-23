import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { LibraryDto } from '@contracts';
import { library as libraryFixture } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { LibraryPicker, readStoredLibrary, selectableLibraries } from './library-picker';

const KEY = 'jfs-test-library';
const library = (id: string, name: string, extra: Partial<LibraryDto> = {}): LibraryDto => libraryFixture({ id: id.padEnd(32, '0'), name, watchCount: 3, ...extra });
const LIBRARIES: LibraryDto[] = [
  library('a1', 'Films'),
  library('a2', 'Films Animé'),
  library('a3', 'Anciens films', { archived: true }),
  library('a4', 'Livres', { collectionType: 'books', watchCount: 0 }),
  library('a5', 'Non suivie', { isTracked: false }),
  library('a6', 'Séries', { collectionType: 'tvshows' }),
];

describe('LibraryPicker', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [LibraryPicker],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(libraryId: string | null = null, collectionType: string | null = null) {
    const fixture = TestBed.createComponent(LibraryPicker);
    fixture.componentRef.setInput('libraryId', libraryId);
    fixture.componentRef.setInput('storageKey', KEY);
    fixture.componentRef.setInput('collectionType', collectionType);
    // La requête reste ouverte tant qu'on n'y répond pas : l'application n'est stable qu'ensuite.
    TestBed.tick();
    http.expectOne('api/v1/libraries').flush({ items: LIBRARIES });
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('ne propose que les bibliothèques actives, suivies et regardées', () => {
    expect(selectableLibraries(LIBRARIES).map((entry) => entry.name)).toEqual(['Films', 'Films Animé', 'Séries']);
  });

  it('ne propose que les bibliothèques du type demandé (page Films : films, page Séries : séries)', () => {
    expect(selectableLibraries(LIBRARIES, 'movies').map((entry) => entry.name)).toEqual(['Films', 'Films Animé']);
    expect(selectableLibraries(LIBRARIES, 'tvshows').map((entry) => entry.name)).toEqual(['Séries']);
  });

  it('revient à « toutes » si la bibliothèque mémorisée n’est pas du type demandé', async () => {
    localStorage.setItem(KEY, 'a1'.padEnd(32, '0'));
    const { fixture } = await render('a1'.padEnd(32, '0'), 'tvshows');
    expect(fixture.componentInstance.libraryId()).toBeNull();
  });

  it('lit un choix mémorisé valide, et ignore le reste', () => {
    expect(readStoredLibrary(undefined)).toBeNull();
    expect(readStoredLibrary(KEY)).toBeNull();
    localStorage.setItem(KEY, 'pas-un-identifiant');
    expect(readStoredLibrary(KEY)).toBeNull();
    localStorage.setItem(KEY, 'a1'.padEnd(32, '0'));
    expect(readStoredLibrary(KEY)).toBe('a1'.padEnd(32, '0'));
  });

  it('affiche « Toutes les bibliothèques » par défaut, avec un nom accessible, sans violation AXE', async () => {
    const { element } = await render();
    const combobox = element.querySelector('[role="combobox"]');
    expect(combobox?.getAttribute('aria-label')).toBe('Bibliothèque');
    expect(element.textContent).toContain('Toutes les bibliothèques');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche la bibliothèque choisie', async () => {
    const { element } = await render('a2'.padEnd(32, '0'));
    expect(element.textContent).toContain('Films Animé');
  });

  it('revient à « toutes » si la bibliothèque mémorisée n’est plus proposée, et oublie le choix', async () => {
    localStorage.setItem(KEY, 'a3'.padEnd(32, '0'));
    const { fixture } = await render('a3'.padEnd(32, '0'));
    expect(fixture.componentInstance.libraryId()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
