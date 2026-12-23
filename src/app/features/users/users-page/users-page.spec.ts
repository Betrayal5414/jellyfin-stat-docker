import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LibraryListResponse } from '@contracts';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { library } from '../../../../testing/media-fixtures';
import { ALICE, userList } from '../../../../testing/users-fixtures';
import { USERS_LIBRARY_KEY, USERS_PERIOD_KEY, UsersPage } from './users-page';

const libraries: LibraryListResponse = {
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  items: [library({ watchCount: 3 })],
};

describe('page Utilisateurs', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [UsersPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(): Promise<{ fixture: ComponentFixture<UsersPage>; element: HTMLElement; requests: TestRequest[] }> {
    const fixture = TestBed.createComponent(UsersPage);
    const requests: TestRequest[] = [];
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/libraries')) request.flush(libraries);
      for (const request of http.match((r) => r.url === 'api/v1/users')) {
        request.flush(userList());
        requests.push(request);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement, requests };
  }

  const cells = (element: HTMLElement) =>
    [...element.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim()));

  it('liste tous les utilisateurs sur 30 jours, par temps, avec leur rang, sans violation AXE', async () => {
    const { element, requests } = await render();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(requests[0]?.request.params.has('libraryId')).toBe(false);

    expect(element.querySelector('p[aria-live="polite"]')?.textContent).toBe('3 utilisateurs, dont 2 actifs sur la période');
    const rows = cells(element);
    expect(rows.map((row) => row.slice(0, 1).concat(row.slice(2, 6)))).toEqual([
      ['1', '4 h 21', '3', '2', '3'],
      ['2', '1 h 15', '5', '1', '4'],
      ['—', '0 s', '0', '0', '0'],
    ]);
    expect(rows[0]?.[1]).toContain('Alice');
    expect(rows[0]?.[1]).toContain('Administrateur');
    expect(rows[2]?.[1]).toContain('Archivé');
    expect(rows[2]?.[6]).toBe('—');
    expect(element.querySelector<HTMLAnchorElement>('tbody a')?.getAttribute('href')).toBe(`/utilisateurs/${ALICE}`);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('trie par nombre de visionnages (du plus grand au plus petit) et affiche alors ce rang', async () => {
    const { fixture, element } = await render();
    [...element.querySelectorAll<HTMLElement>('th')].find((th) => th.textContent?.includes('Visionnages'))?.click();
    await fixture.whenStable();
    expect(cells(element).map((row) => [row[0], row[3]])).toEqual([
      ['1', '5'],
      ['2', '3'],
      ['—', '0'],
    ]);
    expect(element.querySelector('thead th')?.textContent).toContain('par nombre de visionnages');
  });

  it('sur téléphone, une fiche par utilisateur au lieu du tableau, sans violation AXE', async () => {
    stubPhone(true);
    try {
      const { element } = await render();
      expect(element.querySelector('p-table')).toBeNull();
      expect(element.querySelectorAll('app-user-cards li')).toHaveLength(3);
      expect(await axeViolations(element)).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reprend la période et la bibliothèque mémorisées', async () => {
    const library = 'a1'.padEnd(32, '0');
    localStorage.setItem(USERS_PERIOD_KEY, JSON.stringify({ preset: 'all' }));
    localStorage.setItem(USERS_LIBRARY_KEY, library);
    const { requests } = await render();
    expect(requests[0]?.request.params.get('libraryId')).toBe(library);
    expect(requests[0]?.request.params.has('from')).toBe(false);
    expect(requests[0]?.request.params.has('since')).toBe(false);
  });
});
