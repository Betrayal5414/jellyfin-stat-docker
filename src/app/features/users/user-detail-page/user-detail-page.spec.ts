import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  HeatmapResponse,
  HistoryWatchListResponse,
  LibraryListResponse,
  SessionBreakdownResponse,
  StatsOverviewResponse,
  TimeseriesResponse,
  TopMediaResponse,
  UserListResponse,
  UserStatsResponse,
} from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { library } from '../../../../testing/media-fixtures';
import { ALICE, userList } from '../../../../testing/users-fixtures';
import { HistoryState } from '../../history/history-state';
import { USERS_LIBRARY_KEY } from '../users-page/users-page';
import { UserDetailPage } from './user-detail-page';
import { formatRelativeTime } from '../../../shared/pipes/format';

const MINUTE = 60_000;
const period = { from: '2026-10-26', to: '2026-11-24', since: null, timezone: 'Europe/Paris' };
const user = { id: ALICE, name: 'Alice', primaryImageTag: null, archived: false, isAdministrator: true, excludedFromStats: false };
const profile: UserStatsResponse = {
  user,
  timezone: 'Europe/Paris',
  totals: { watchCount: 4, totalPlayMs: 300 * MINUTE, completedCount: 2, userCount: 1, itemCount: 4, firstWatchedAt: '2026-09-02T18:00:00.000Z', lastWatchedAt: '2026-11-22T00:20:00.000Z' },
  windows: [
    { key: 'today', watchCount: 0, totalPlayMs: 0 },
    { key: 'last7Days', watchCount: 2, totalPlayMs: 201 * MINUTE },
    { key: 'last30Days', watchCount: 3, totalPlayMs: 261 * MINUTE },
    { key: 'all', watchCount: 4, totalPlayMs: 300 * MINUTE },
  ],
};
const overview: StatsOverviewResponse = {
  period,
  totals: { watchCount: 3, totalPlayMs: 261 * MINUTE, completedCount: 2, userCount: 1, itemCount: 3, firstWatchedAt: '2026-11-10T10:00:00.000Z', lastWatchedAt: '2026-11-22T00:20:00.000Z' },
  byMediaType: [{ mediaType: 'Movie', watchCount: 3, totalPlayMs: 261 * MINUTE }],
  byLibrary: [
    { libraryId: 'a1'.padEnd(32, '0'), name: 'Films', watchCount: 2, totalPlayMs: 201 * MINUTE },
    { libraryId: null, name: 'Bibliothèque inconnue', watchCount: 1, totalPlayMs: 60 * MINUTE },
  ],
};
const heatmap: HeatmapResponse = {
  period,
  cells: Array.from({ length: 168 }, (_, index) => {
    const dow = Math.floor(index / 24) + 1;
    const hour = index % 24;
    const busy = dow === 6 && hour === 20;
    return { dow, hour, watchCount: busy ? 2 : 0, totalPlayMs: busy ? 201 * MINUTE : 0 };
  }),
};
const media = (id: string, name: string) => ({ id, name, type: 'Movie', seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: 2024, primaryImageTag: null, primaryBlurhash: null, isPlaceholder: false, archived: false });
const topMovies: TopMediaResponse = { period, items: [{ media: media('c1'.padEnd(32, '0'), 'Film un'), watchCount: 1, totalPlayMs: 111 * MINUTE, completedCount: 1, userCount: 1, lastWatchedAt: null }] };
const topSeries: TopMediaResponse = { period, items: [] };
const clients: SessionBreakdownResponse = { period, items: [{ key: 'Jellyfin Web', sessionCount: 3, totalPlayMs: 201 * MINUTE, userCount: 1 }, { key: null, sessionCount: 1, totalPlayMs: 60 * MINUTE, userCount: 1 }] };
const history: HistoryWatchListResponse = { total: 1, items: [historyWatch([playbackSession({ user: { id: ALICE, name: 'Alice', primaryImageTag: null } })])] };
const timeseries: TimeseriesResponse = {
  period, granularity: 'day', groupBy: 'mediaType', periods: ['2026-11-21', '2026-11-22'],
  series: [{ key: 'Movie', label: 'Films', values: [{ watchCount: 2, totalPlayMs: 201 * MINUTE }, { watchCount: 0, totalPlayMs: 0 }] }],
};
const libraries: LibraryListResponse = {
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  items: [library({ watchCount: 2 })],
};

describe('fiche d’un utilisateur', { timeout: 15_000 }, () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [UserDetailPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: 'historique', children: [] }]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Répond à toutes les requêtes de la fiche ; `ranking` remplace la liste des utilisateurs. */
  async function render(id: string, options: { profile?: (request: TestRequest) => void; ranking?: UserListResponse } = {}) {
    const fixture: ComponentFixture<UserDetailPage> = TestBed.createComponent(UserDetailPage);
    fixture.componentRef.setInput('id', id);
    const requests: TestRequest[] = [];
    const answer = (url: string, body: object, param?: [string, string]) => {
      for (const request of http.match((r) => r.url === `api/v1/${url}` && (!param || r.params.get(param[0]) === param[1]))) {
        request.flush(body);
        requests.push(request);
      }
    };
    for (let round = 0; round < 4; round += 1) {
      TestBed.tick();
      for (const request of http.match(`api/v1/users/${id}/stats`)) (options.profile ?? ((r: TestRequest) => r.flush(profile)))(request);
      answer('libraries', libraries);
      answer('stats/overview', overview);
      answer('users', options.ranking ?? userList());
      answer('stats/heatmap', heatmap);
      answer('stats/top-media', topMovies, ['type', 'Movie']);
      answer('stats/top-media', topSeries, ['type', 'Series']);
      answer('stats/top-clients', clients);
      answer('history/watches', history);
      answer('stats/timeseries', timeseries);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement, requests };
  }

  it('affiche l’utilisateur, ses chiffres sur la période et son rang, sans violation AXE', async () => {
    const { element, requests } = await render(ALICE);
    expect(element.querySelector('h1')?.textContent).toBe('Alice');
    expect(element.textContent).toContain('Administrateur');
    // Mois écrit selon la langue chargée (français dans l'application, non chargée ici).
    expect(element.querySelector('.identity__meta')?.textContent).toMatch(/Première lecture le 2 \S+ 2026 · dernière lecture/);

    // « En bref » : les fenêtres de la fiche, indépendantes de la période.
    const windows = [...element.querySelectorAll('.windows > div')].map((line) => [...line.querySelectorAll('dt, dd > span')].map((part) => part.textContent?.trim()).join(' | '));
    expect(windows).toEqual([
      'Aujourd’hui | 0 s | 0 visionnage',
      '7 derniers jours | 3 h 21 | 2 visionnages',
      '30 derniers jours | 4 h 21 | 3 visionnages',
      'Depuis toujours | 5 h 00 | 4 visionnages',
    ]);

    expect([...element.querySelectorAll('app-key-figures p')].map((line) => line.textContent?.trim()).join(' | ')).toBe(
      'Visionnages | 3 | Médias regardés | 3 | Films et épisodes distincts | Dernière lecture | ' + formatRelativeTime('2026-11-22T00:20:00.000Z') + ' | Classement | 1er sur 2 | par temps · 2e en visionnages',
    );
    expect(element.querySelector('app-key-figures [role="img"]')?.getAttribute('aria-label')).toBe('67 % des visionnages terminés');

    // Toutes les statistiques portent sur l'utilisateur ; le classement porte sur tous.
    const stats = requests.filter((r) => r.request.url.startsWith('api/v1/stats/') || r.request.url === 'api/v1/history/watches');
    expect(stats).toHaveLength(7);
    for (const request of stats) expect(request.request.params.get('userId')).toBe(ALICE);
    expect(requests.find((r) => r.request.url === 'api/v1/users')?.request.params.has('userId')).toBe(false);

    expect(element.querySelector('app-heatmap .peak')?.textContent).toContain('samedi, de 20 h à 21 h');
    expect(element.textContent).toContain('Film un');
    // Plus de classement des genres.
    expect(element.querySelector('[aria-labelledby="titre-genres"]')).toBeNull();
    expect(element.textContent).toContain('Jellyfin Web');
    expect(element.querySelector('app-recent-activity')?.textContent).not.toContain('Alice');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('sans visionnage sur la période, n’a pas de rang', async () => {
    const ranking = userList();
    ranking.items[0]!.rank = { duration: null, plays: null };
    const { element } = await render(ALICE, { ranking });
    const rank = element.querySelector('app-key-figures');
    expect(rank?.textContent).toContain('—');
    expect(rank?.textContent).toContain('Aucun visionnage sur la période');
  });

  it('suit la bibliothèque mémorisée et ouvre l’historique filtré sur l’utilisateur', async () => {
    const library = 'a1'.padEnd(32, '0');
    localStorage.setItem(USERS_LIBRARY_KEY, library);
    const state = TestBed.inject(HistoryState);
    state.table.set({ first: 100, rows: 50, sortField: 'startedAt', sortOrder: -1 });
    const { element, requests } = await render(ALICE);
    for (const request of requests.filter((r) => r.request.url !== 'api/v1/libraries')) expect(request.request.params.get('libraryId')).toBe(library);

    const link = [...element.querySelectorAll<HTMLAnchorElement>('a')].find((anchor) => anchor.textContent?.includes('Voir son historique'));
    expect(link?.getAttribute('href')).toBe('/historique');
    link?.click();
    expect(state.filters()).toMatchObject({ userIds: [ALICE], libraryId: library, search: '' });
    expect(state.table().first).toBe(0);
  });

  it('annonce un utilisateur introuvable, sans notification ni autre requête', async () => {
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const unknown = 'ff'.padEnd(32, '0');
    const { element, requests } = await render(unknown, {
      profile: (request) => request.flush({ error: { code: 'NOT_FOUND', message: 'Utilisateur introuvable.' } }, { status: 404, statusText: 'Not Found' }),
    });
    expect(element.querySelector('h1')?.textContent).toBe('Utilisateur introuvable');
    expect(element.textContent).toContain('Cet utilisateur n’existe pas ou plus.');
    expect(requests).toHaveLength(0);
    expect(add).not.toHaveBeenCalled();
  });
});
