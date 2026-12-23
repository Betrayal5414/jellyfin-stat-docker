import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { HistoryFiltersResponse, HistoryWatchListResponse, LibraryListResponse, PlaybackSessionDto, StatsSettingsResponse } from '@contracts';
import { playbackSession } from '../../../../testing/history-fixtures';
import { answerConfirmations, axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { HistoryState } from '../history-state';
import { HistoryPage, SEARCH_DEBOUNCE_MS, watchRow } from './history-page';

/** Visionnage de test regroupant les lectures données (même calcul que le backend). */
const watch = (key: string, sessions: PlaybackSessionDto[], completed: boolean | null = null, completion: number | null = null, completionEstimated = false) => ({
  key,
  watchId: key.startsWith('w') ? Number(key.slice(1)) : null,
  completed,
  completion,
  completionEstimated,
  startedAt: sessions[0]!.startedAt,
  watchedAt: sessions[0]!.startedAt,
  playDurationMs: sessions.reduce((sum, session) => sum + session.playDurationMs, 0),
  sessions,
});
const FILM = { id: 'c1'.padEnd(32, '0'), name: 'Film un', type: 'Movie', indexNumber: null, parentIndexNumber: null, deleted: false };
const history: HistoryWatchListResponse = {
  total: 2,
  items: [
    watch('w9', [playbackSession()], true),
    watch('w4', [playbackSession({ id: 3, series: null, item: FILM, playMethod: 'Transcode', counted: false, playDurationMs: 3000 })]),
  ],
};
/** Film vu en deux fois : sur le salon, puis repris sur le téléphone. */
const resumed: HistoryWatchListResponse = {
  total: 1,
  items: [
    watch('w7', [
      playbackSession({ id: 11, series: null, item: FILM, startedAt: '2026-11-26T16:31:00.000Z', playDurationMs: 4 * 60_000 }),
      playbackSession({ id: 12, series: null, item: FILM, startedAt: '2026-11-26T16:36:00.000Z', playDurationMs: 11 * 60_000, state: 'active', device: { id: 'device-2', name: 'Téléphone' } }),
    ]),
  ],
};
const filters: HistoryFiltersResponse = {
  users: [
    { id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null },
    { id: 'b2'.padEnd(32, '0'), name: 'Bruno', primaryImageTag: null },
  ],
  clients: ['Jellyfin Web'],
  playMethods: ['DirectPlay', 'Transcode'],
};
const settings: StatsSettingsResponse = {
  settings: { minPlaySeconds: 30, completionPercent: 90, completionRemainingMinutes: 10, resumeWindowHours: 4, resumeMinPercent: 5, resumeMaxDays: 30, watchDate: 'end', timezone: 'Europe/Paris', version: 1 },
  state: { watchCount: 0, outdatedCount: 0, pendingSessionCount: 0, rebuildRunning: false, rebuildQueued: false },
};
const libraries: LibraryListResponse = { period: { from: null, to: null, since: null, timezone: 'Europe/Paris' }, items: [] };

describe('page Historique', () => {
  let http: HttpTestingController;
  let response: HistoryWatchListResponse;
  /** Réglages des statistiques renvoyés au composant (date d'un visionnage : fin par défaut). */
  let statsResponse: StatsSettingsResponse;

  beforeEach(() => {
    // Filtres mémorisés dans le navigateur : chaque test part d'un stockage vide.
    localStorage.clear();
    response = history;
    statsResponse = settings;
    TestBed.configureTestingModule({
      imports: [HistoryPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Répond à toutes les requêtes en attente ; renvoie celles de la liste. */
  async function flush(fixture: ComponentFixture<unknown>): Promise<TestRequest[]> {
    const lists: TestRequest[] = [];
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/history/filters')) request.flush(filters);
      for (const request of http.match('api/v1/settings/stats')) request.flush(statsResponse);
      for (const request of http.match('api/v1/libraries')) request.flush(libraries);
      for (const request of http.match((r) => r.url === 'api/v1/history/watches')) {
        request.flush(response);
        lists.push(request);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return lists;
  }

  async function render() {
    const fixture = TestBed.createComponent(HistoryPage);
    const requests = await flush(fixture);
    return { fixture, requests, element: fixture.nativeElement as HTMLElement };
  }

  /** En-tête d'une colonne, par son titre. */
  const column = (element: HTMLElement, label: string) => [...element.querySelectorAll<HTMLElement>('thead th')].find((th) => th.textContent?.includes(label))!;

  /** Ouvre le menu de filtre d'une colonne (attaché au <body>). */
  async function openFilter(fixture: ComponentFixture<unknown>, element: HTMLElement, label: string): Promise<void> {
    column(element, label).querySelector<HTMLButtonElement>('p-columnfilter button')!.click();
    await fixture.whenStable();
  }

  /** Bouton du filtre « État », dans la barre d'outils (l'état n'a pas de colonne). */
  const stateFilter = (element: HTMLElement) => [...element.querySelectorAll<HTMLButtonElement>('p-columnfilter button')].find((button) => button.textContent?.trim() === 'État')!;

  async function openStateFilter(fixture: ComponentFixture<unknown>, element: HTMLElement): Promise<void> {
    stateFilter(element).click();
    await fixture.whenStable();
  }

  /** Bouton de l'entonnoir ouvert (« Effacer » ou « Appliquer »). */
  function overlayButton(label: 'Effacer' | 'Appliquer'): HTMLButtonElement {
    const overlay = document.querySelector<HTMLElement>('[data-pc-section="filteroverlay"]')!;
    return [...overlay.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === label)!;
  }

  afterEach(() => document.body.querySelectorAll('[data-pc-section="filteroverlay"]').forEach((node) => node.remove()));

  it('demande la première page, triée par date, sans les lectures courtes ni limite de période', async () => {
    const { requests, element } = await render();
    expect(requests).toHaveLength(1);
    const params = requests[0]!.request.params;
    expect(Object.fromEntries(params.keys().map((key) => [key, params.get(key)]))).toEqual({
      limit: '50', offset: '0', sort: 'startedAt', order: 'desc', includeShort: 'false',
    });

    expect(element.querySelector('h1')?.textContent).toBe('Historique');
    expect(element.querySelector('[aria-live="polite"]')?.textContent).toBe('2 visionnages');
    const rows = [...element.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('Série - Le froid');
    // Part regardée : 45 min atteintes sur 50.
    expect(rows[0]?.textContent).toContain('90 %');
    expect(rows[0]?.querySelector('p-progressbar')).not.toBeNull();
    // Terminé (règle des statistiques) : annoncé aux lecteurs d'écran, barre verte.
    expect(rows[0]?.querySelector('.sr-only')?.textContent).toBe(', terminé');
    expect(rows[1]?.textContent).not.toContain('terminé');
    // La date mène au détail de la lecture, puis l'utilisateur à sa fiche, le titre à la fiche (la série pour un épisode).
    const links = [...rows[0]!.querySelectorAll('a')];
    expect(links[0]?.getAttribute('href')).toBe('/historique/9');
    expect(links[1]?.getAttribute('href')).toBe(`/utilisateurs/${'b1'.padEnd(32, '0')}`);
    // Date affichée dans le fuseau de la machine qui lance les tests (Paris sur le poste, UTC chez GitHub).
    const start = new Date(playbackSession().startedAt);
    const two = (n: number) => String(n).padStart(2, '0');
    const local = `${two(start.getDate())}/${two(start.getMonth() + 1)}/${start.getFullYear()} à ${two(start.getHours())}:${two(start.getMinutes())}`;
    expect(links[0]?.getAttribute('aria-label')).toBe(`Détail de la lecture du ${local}`);
    // Le titre d'un épisode mène à la fiche de l'épisode.
    expect(links[2]?.getAttribute('href')).toBe(`/series/${'d1'.padEnd(32, '0')}/episodes/${'e1'.padEnd(32, '0')}`);
    // Une seule lecture : pas de bouton pour déplier.
    expect(rows[0]?.querySelector('button[aria-label^="Afficher les"]')).toBeNull();
    expect(rows[1]?.textContent).toContain('Transcodage');
    expect(rows[1]?.textContent).toContain('Courte');
    // Toute la base : pas de sélecteur de période.
    expect(element.querySelector('app-period-picker')).toBeNull();
    // Méthode en étiquette, utilisateur avec sa photo (ou son initiale).
    expect(rows[1]?.querySelector('app-method-tag p-tag')?.textContent).toContain('Transcodage');
    expect(rows[0]?.querySelector('app-user-avatar')).not.toBeNull();
  });

  it('regroupe les reprises sur une ligne, dépliable, sans violation AXE', async () => {
    response = resumed;
    const { fixture, element } = await render();
    const row = element.querySelector('tbody tr')!;
    // Utilisateur, puis titre (la date d'un visionnage repris n'est pas un lien).
    expect(row.querySelectorAll('a')[1]?.getAttribute('href')).toBe(`/films/${'c1'.padEnd(32, '0')}`);
    expect(row.textContent).toContain('Film un');
    expect(row.textContent).toContain('2 lectures');
    expect(row.textContent).toContain('15 min');
    expect(row.textContent).toContain('2 appareils');
    // État de la dernière lecture.
    expect(row.textContent).toContain('En cours');
    const toggle = row.querySelector<HTMLButtonElement>('button[aria-label^="Afficher les"]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Afficher les 2 lectures de Film un');

    toggle.click();
    await fixture.whenStable();
    const rows = [...element.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(3);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // Visionnage daté à sa fin (défaut) : la reprise d'abord, puis la première lecture.
    expect(rows.slice(1).map((line) => line.querySelector('a')?.getAttribute('href'))).toEqual(['/historique/12', '/historique/11']);
    expect(rows[1]?.textContent).toContain('Reprise');
    expect(rows[1]?.textContent).toContain('Téléphone');
    expect(rows[2]?.textContent).toContain('Lecture');
    expect(rows[2]?.textContent).toContain('4 min');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('daté au début : lectures dépliées dans l’ordre chronologique', async () => {
    statsResponse = { ...settings, settings: { ...settings.settings, watchDate: 'start' } };
    response = resumed;
    const { fixture, element } = await render();
    element.querySelector<HTMLButtonElement>('tbody button[aria-label^="Afficher les"]')!.click();
    await fixture.whenStable();
    const rows = [...element.querySelectorAll('tbody tr')];
    expect(rows.slice(1).map((line) => line.querySelector('a')?.getAttribute('href'))).toEqual(['/historique/11', '/historique/12']);
    expect(rows[1]?.textContent).toContain('Lecture');
  });

  it('date un visionnage par sa date de référence (fin de la dernière lecture si le réglage le demande)', async () => {
    // Commencé le 23/11, fini le 25/11 : le serveur renvoie la date choisie par le réglage dans `watchedAt`.
    const ended = new Date('2026-11-25T21:30:00.000Z');
    response = { total: 1, items: [{ ...watch('w9', [playbackSession()]), watchedAt: ended.toISOString() }] };
    const { element } = await render();
    const two = (n: number) => String(n).padStart(2, '0');
    const day = `${two(ended.getDate())}/${two(ended.getMonth() + 1)}/${ended.getFullYear()}`;
    expect(element.querySelector('tbody tr td:nth-child(3)')?.textContent).toContain(day);
    expect(element.querySelector('tbody tr td:nth-child(3)')?.textContent).toContain(`${two(ended.getHours())}:${two(ended.getMinutes())}`);
  });

  it('ne présente aucune violation AXE', async () => {
    const { element } = await render();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche les lectures courtes avec l’option, en revenant à la première page', async () => {
    TestBed.inject(HistoryState).table.update((table) => ({ ...table, first: 50 }));
    const { fixture, element } = await render();
    await openStateFilter(fixture, element);
    expect(document.body.textContent).toContain('Moins de 30 s, non comptées dans les statistiques');
    document.querySelector<HTMLInputElement>('#lectures-courtes')!.click();
    TestBed.tick();
    // Rien ne change avant « Appliquer ».
    http.expectNone((r) => r.url === 'api/v1/history/watches');
    overlayButton('Appliquer').click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('includeShort')).toBe('true');
    expect(request?.request.params.get('offset')).toBe('0');
  });

  it('affiche les lectures masquées avec l’option', async () => {
    const { fixture, element } = await render();
    await openStateFilter(fixture, element);
    document.querySelector<HTMLInputElement>('#lectures-masquees')!.click();
    overlayButton('Appliquer').click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('hidden')).toBe('include');
  });

  it('cherche après une courte pause dans la saisie', async () => {
    const { fixture, element } = await render();
    const input = element.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = '  froid ';
    input.dispatchEvent(new Event('input'));
    TestBed.tick();
    http.expectNone((r) => r.url === 'api/v1/history/watches');
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DEBOUNCE_MS + 50));
    const [request] = await flush(fixture);
    expect(request?.request.params.get('q')).toBe('froid');
  });

  it('signale un média supprimé de Jellyfin par une étiquette, sans violation AXE', async () => {
    response = {
      total: 2,
      items: [
        watch('w7', [playbackSession({ id: 7, series: null, item: { ...FILM, deleted: true } })]),
        watch('w8', [playbackSession({ id: 8, series: null, item: FILM })]),
      ],
    };
    const { element } = await render();
    const rows = [...element.querySelectorAll('tbody tr')];
    expect(rows[0]?.querySelector('p-tag')?.textContent?.trim()).toBe('Supprimé');
    expect([...(rows[1]?.querySelectorAll('p-tag') ?? [])].some((tag) => tag.textContent?.includes('Supprimé'))).toBe(false);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('montre la part estimée des lectures sans position (import), précédée de « ≈ »', async () => {
    const imported = playbackSession({ id: 5, source: 'jellystat_import', isEstimated: true, maxPositionTicks: null, playDurationMs: 44 * 60_000 });
    response = { total: 2, items: [watch('w5', [imported], true, 0.9184, true), watch('s6', [{ ...imported, id: 6, runtimeTicks: null }])] };
    const { element } = await render();
    const cells = [...element.querySelectorAll('tbody tr')].map((row) => row.textContent?.replace(/\s+/g, ' ') ?? '');
    // Valeur des statistiques (44 min sur 50) ; lue « environ 92 %, terminé ».
    // « ≈ » visible (caché aux lecteurs d'écran), « environ » lu à sa place.
    expect(cells[0]).toContain('≈ environ 92 %');
    expect(cells[0]).toContain(', terminé');
    // Durée du média inconnue : pas de pourcentage.
    expect(cells[1]).not.toContain('%');
  });

  /** Ouvre l'entonnoir Média et saisit un nom (le choix de bibliothèque charge la liste : `flush` y répond). */
  async function typeMediaName(fixture: ComponentFixture<unknown>, element: HTMLElement, text: string): Promise<HTMLInputElement> {
    column(element, 'Média').querySelector<HTMLButtonElement>('p-columnfilter button')!.click();
    await flush(fixture);
    const input = document.querySelector<HTMLInputElement>('[data-pc-section="filteroverlay"] input[type="search"]')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    TestBed.tick();
    return input;
  }

  it('filtre par nom de média seulement avec « Appliquer », sans violation AXE', async () => {
    const { fixture, element } = await render();
    await typeMediaName(fixture, element, ' froid ');
    const overlay = document.querySelector<HTMLElement>('[data-pc-section="filteroverlay"]')!;
    expect(overlay.querySelector('p-select[ariaLabel="Type de média"]')).toBeNull();
    // Saisir ne filtre pas, même après une pause.
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DEBOUNCE_MS + 50));
    http.expectNone((r) => r.url === 'api/v1/history/watches');
    expect(await axeViolations(overlay)).toEqual([]);
    overlayButton('Appliquer').click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('media')).toBe('froid');
    expect(request?.request.params.get('q')).toBeNull();
    expect(column(element, 'Média').querySelector('svg[data-p-icon="filter-fill"]')).not.toBeNull();
  });

  it('applique le nom du média avec la touche Entrée', async () => {
    const { fixture, element } = await render();
    const input = await typeMediaName(fixture, element, 'froid');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const [request] = await flush(fixture);
    expect(request?.request.params.get('media')).toBe('froid');
  });

  it('abandonne les choix d’un entonnoir fermé sans « Appliquer », et « Effacer » remet la colonne à zéro', async () => {
    TestBed.inject(HistoryState).setFilters({ mediaSearch: 'froid', client: 'Jellyfin Web' });
    const { fixture, element } = await render();
    await typeMediaName(fixture, element, 'chaud');
    // Fermé sans appliquer (clic sur l'entonnoir) : le filtre reste « froid », et la saisie est oubliée.
    column(element, 'Média').querySelector<HTMLButtonElement>('p-columnfilter button')!.click();
    await fixture.whenStable();
    http.expectNone((r) => r.url === 'api/v1/history/watches');
    column(element, 'Média').querySelector<HTMLButtonElement>('p-columnfilter button')!.click();
    await flush(fixture);
    await fixture.whenStable();
    expect(document.querySelector<HTMLInputElement>('[data-pc-section="filteroverlay"] input[type="search"]')?.value).toBe('froid');
    overlayButton('Effacer').click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('media')).toBeNull();
    // Les autres colonnes ne bougent pas.
    expect(request?.request.params.get('client')).toBe('Jellyfin Web');
  });

  it('réinitialise tous les filtres et la recherche d’un clic, en gardant le tri', async () => {
    const state = TestBed.inject(HistoryState);
    state.setFilters({ mediaSearch: 'froid', client: 'Jellyfin Web', includeShort: true, search: 'alice' });
    state.table.update((table) => ({ ...table, sortField: 'playDuration', sortOrder: 1 }));
    const { fixture, element } = await render();
    // Placé juste avant « Actualiser ».
    const reset = element.querySelector<HTMLButtonElement>('button[aria-label="Réinitialiser les filtres"]')!;
    expect(reset.closest('p-button')?.nextElementSibling?.querySelector('button')?.getAttribute('aria-label')).toBe('Actualiser');
    reset.click();
    const [request] = await flush(fixture);
    for (const param of ['media', 'client', 'q']) expect(request?.request.params.get(param)).toBeNull();
    expect(request?.request.params.get('includeShort')).toBe('false');
    expect(request?.request.params.get('sort')).toBe('playDuration');
    expect(element.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('');
    // Plus aucun filtre : le bouton disparaît.
    expect(element.querySelector('button[aria-label="Réinitialiser les filtres"]')).toBeNull();
  });

  describe('sur téléphone', () => {
    beforeEach(() => stubPhone(true));
    afterEach(() => vi.unstubAllGlobals());

    const button = (root: ParentNode, label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find((entry) => (entry.getAttribute('aria-label') ?? entry.textContent)?.trim() === label)!;

    it('remplace le tableau par une liste, dont une ligne ouvre le détail, sans violation AXE', async () => {
      const { fixture, element } = await render();
      expect(element.querySelector('p-table')).toBeNull();
      const rows = [...element.querySelectorAll<HTMLButtonElement>('app-history-list li button')];
      expect(rows).toHaveLength(2);
      expect(await axeViolations(element)).toEqual([]);

      rows[0]!.click();
      await flush(fixture);
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Série - Le froid');
    });

    it('compte les filtres réglés sur le bouton « Filtres »', async () => {
      TestBed.inject(HistoryState).setFilters({ client: 'Jellyfin Web', includeShort: true });
      const { element } = await render();
      expect(button(element, 'Filtres et tri (2 filtres actifs)')).toBeTruthy();
      expect(element.querySelector('p-overlaybadge')?.textContent).toContain('2');
    });

    it('coche des visionnages, les masque, puis quitte la sélection', async () => {
      const { fixture, element } = await render();
      button(element, 'Sélectionner').click();
      await fixture.whenStable();
      const bar = () => element.querySelector<HTMLElement>('[aria-label="Actions sur la sélection"]');
      expect(bar()?.textContent).toContain('Aucun visionnage coché');
      expect(button(bar()!, 'Masquer').disabled).toBe(true);

      const rows = () => [...element.querySelectorAll<HTMLButtonElement>('app-history-list li button')];
      rows()[0]!.click();
      await fixture.whenStable();
      expect(bar()?.textContent).toContain('1 visionnage sélectionné');
      button(bar()!, 'Tout cocher').click();
      await fixture.whenStable();
      expect(rows().every((row) => row.getAttribute('aria-checked') === 'true')).toBe(true);
      expect(await axeViolations(element)).toEqual([]);

      button(bar()!, 'Masquer').click();
      await fixture.whenStable();
      const request = http.expectOne('api/v1/history/hide');
      expect(request.request.body).toEqual({ ids: [9, 3], hidden: true });
      request.flush({ updated: 2 });
      await flush(fixture);
      expect(bar()).toBeNull();
    });
  });

  it('huit colonnes : part regardée sous la durée, méthode sous l’appareil, état à côté du titre', async () => {
    const { element } = await render();
    const titles = [...element.querySelectorAll('thead th')].map((th) => th.textContent?.trim()).filter(Boolean);
    expect(titles).toEqual(['Lectures du visionnage', 'Date', 'Utilisateur', 'Média', 'Durée', 'Appareil', 'Actions']);
    const cells = [...element.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim()));
    expect(cells[0]).toHaveLength(8);
    expect(cells[0]?.[5]).toMatch(/^42 min ?90 %/);
    expect(cells[0]?.[6]).toMatch(/^Salon ?Jellyfin Web ?Directe$/);
    expect(cells[1]?.[4]).toContain('Courte');
    // Le nom lu du bouton « État » contient son texte.
    expect(stateFilter(element).getAttribute('aria-label')).toContain('État');
  });

  describe('sur grand écran (carte d’au moins 1 540 px)', () => {
    // jsdom ne mesure rien : la carte annonce sa largeur par un ResizeObserver simulé.
    beforeEach(() =>
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(private readonly callback: (entries: { contentRect: { width: number } }[]) => void) {}
          observe(): void {
            this.callback([{ contentRect: { width: 1600 } }]);
          }
          disconnect(): void {}
        },
      ),
    );
    afterEach(() => vi.unstubAllGlobals());

    it('onze colonnes, avec Regardé, Méthode et État à part, sans violation AXE', async () => {
      const { fixture, element } = await render();
      fixture.detectChanges();
      await fixture.whenStable();
      const titles = [...element.querySelectorAll('thead th')].map((th) => th.textContent?.trim()).filter(Boolean);
      expect(titles).toEqual(['Lectures du visionnage', 'Date', 'Utilisateur', 'Média', 'Durée', 'Regardé', 'Appareil', 'Méthode', 'État', 'Actions']);
      const cells = [...element.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim()));
      expect(cells[0]).toHaveLength(11);
      expect(cells[0]?.[5]).toBe('42 min');
      expect(cells[0]?.[6]).toMatch(/^90 %/);
      expect(cells[0]?.[7]).toBe('Salon Jellyfin Web');
      expect(cells[0]?.[8]).toBe('Directe');
      expect(cells[1]?.[9]).toContain('Courte');
      expect(cells[1]?.[4]).not.toContain('Courte');
      expect(await axeViolations(element)).toEqual([]);
    });

    it('filtre la méthode dans sa colonne, l’application seule dans « Appareil »', async () => {
      TestBed.inject(HistoryState).setFilter('playMethod', 'Transcode');
      const { fixture, element } = await render();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(column(element, 'Méthode').querySelector('svg[data-p-icon="filter-fill"]')).not.toBeNull();
      expect(column(element, 'Appareil').querySelector('svg[data-p-icon="filter-fill"]')).toBeNull();
      await openFilter(fixture, element, 'Appareil');
      const overlay = document.querySelector<HTMLElement>('[data-pc-section="filteroverlay"]')!;
      expect(overlay.querySelectorAll('p-select')).toHaveLength(1);
      // « Effacer » de l'appareil garde la méthode.
      overlayButton('Effacer').click();
      const [request] = await flush(fixture);
      expect(request?.request.params.get('playMethod')).toBe('Transcode');
    });
  });

  it('filtre par application et par méthode dans le même entonnoir', async () => {
    TestBed.inject(HistoryState).setFilter('playMethod', 'Transcode');
    const { fixture, element } = await render();
    expect(column(element, 'Appareil').querySelector('svg[data-p-icon="filter-fill"]')).not.toBeNull();
    await openFilter(fixture, element, 'Appareil');
    const overlay = document.querySelector<HTMLElement>('[data-pc-section="filteroverlay"]')!;
    expect(overlay.querySelectorAll('p-select')).toHaveLength(2);
    expect(await axeViolations(overlay)).toEqual([]);
    overlayButton('Effacer').click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('playMethod')).toBeNull();
  });

  it('trie par la colonne choisie', async () => {
    const { fixture, element } = await render();
    [...element.querySelectorAll<HTMLElement>('th')].find((th) => th.textContent?.includes('Durée'))?.click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('sort')).toBe('playDuration');
    expect(request?.request.params.get('order')).toBe('asc');
  });

  it('change de page depuis la barre d’outils', async () => {
    response = { ...history, total: 120 };
    const { fixture, element } = await render();
    expect(element.textContent).toContain('1 sur 3');
    expect(element.querySelector<HTMLButtonElement>('button[aria-label="Page précédente"]')?.disabled).toBe(true);
    element.querySelector<HTMLButtonElement>('button[aria-label="Page suivante"]')!.click();
    const [request] = await flush(fixture);
    expect(request?.request.params.get('offset')).toBe('50');
    expect(element.textContent).toContain('2 sur 3');
    expect(element.querySelector('label[for="lignes-par-page"]')?.textContent).toBe('Lignes');
  });

  it('filtre sur plusieurs utilisateurs et colore l’entonnoir de la colonne, sans violation AXE', async () => {
    const [alice, bruno] = filters.users.map((user) => user.id);
    TestBed.inject(HistoryState).setFilter('userIds', [alice!, bruno!]);
    const { fixture, requests, element } = await render();
    expect(requests[0]?.request.params.getAll('userId')).toEqual([alice, bruno]);
    expect(column(element, 'Utilisateur').querySelector('svg[data-p-icon="filter-fill"]')).not.toBeNull();
    expect(column(element, 'Appareil').querySelector('svg[data-p-icon="filter-fill"]')).toBeNull();

    await openFilter(fixture, element, 'Utilisateur');
    const overlay = document.querySelector<HTMLElement>('[data-pc-section="filteroverlay"]')!;
    expect(overlay.querySelector('p-multiselect')).not.toBeNull();
    expect(await axeViolations(overlay)).toEqual([]);
  });

  it('retrouve les filtres en revenant sur la page', async () => {
    TestBed.inject(HistoryState).setFilter('mediaSearch', 'froid');
    const { requests, element } = await render();
    expect(requests[0]?.request.params.get('media')).toBe('froid');
    expect(column(element, 'Média').querySelector('svg[data-p-icon="filter-fill"]')).not.toBeNull();
  });

  describe('actions sur les lectures', () => {
    it('masque un visionnage depuis son menu, puis recharge la liste', async () => {
      response = resumed;
      const { fixture, element } = await render();
      const menuButton = element.querySelector<HTMLButtonElement>('tbody tr button[aria-haspopup="menu"]')!;
      expect(menuButton.getAttribute('aria-label')).toBe('Actions sur les 2 lectures de Film un par Alice');
      menuButton.click();
      await fixture.whenStable();
      const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent?.includes('Masquer'))!;
      expect(menuButton.getAttribute('aria-expanded')).toBe('true');
      item.querySelector<HTMLElement>('a')?.click();
      const hide = http.expectOne('api/v1/history/hide');
      expect(hide.request.body).toEqual({ ids: [11, 12], hidden: true });
      hide.flush({ updated: 2 });
      expect(await flush(fixture)).toHaveLength(1);
    });

    it('supprime définitivement les visionnages cochés, après confirmation, sauf les lectures en cours', async () => {
      response = resumed;
      answerConfirmations(true);
      const { fixture, element } = await render();
      expect(element.textContent).not.toContain('Tout désélectionner');
      element.querySelector<HTMLElement>('tbody tr p-tablecheckbox input')!.click();
      await fixture.whenStable();
      expect(element.textContent).toContain('1 visionnage sélectionné (2 lectures)');
      const remove = [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Supprimer définitivement'))!;
      remove.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const request = http.expectOne('api/v1/history/delete');
      // Lecture 12 en cours : pas envoyée.
      expect(request.request.body).toEqual({ ids: [11] });
      request.flush({ deleted: 1, skipped: 0 });
      expect(await flush(fixture)).toHaveLength(1);
      expect(element.textContent).not.toContain('visionnage sélectionné');
      expect(await axeViolations(element)).toEqual([]);
    });

    it('coche une lecture dépliée seule, et recoche le visionnage entier quand toutes ses lectures le sont', async () => {
      response = resumed;
      const { fixture, element } = await render();
      const watchBox = () => element.querySelector<HTMLInputElement>('tbody tr p-tablecheckbox input')!;
      watchBox().click();
      await fixture.whenStable();
      element.querySelector<HTMLButtonElement>('tbody tr button[aria-label^="Afficher les"]')!.click();
      await fixture.whenStable();
      // Visionnage coché : ses lectures dépliées le sont aussi.
      // Ordre des lignes dépliées (visionnage daté à sa fin) : lecture 12, puis lecture 11.
      const boxes = [...element.querySelectorAll<HTMLInputElement>('tr.bg-emphasis p-checkbox input')];
      expect(boxes).toHaveLength(2);
      expect(boxes[1]!.getAttribute('aria-label')).toMatch(/^Sélectionner la lecture du 26\/11\/2026 à /);
      expect(boxes.every((box) => box.checked)).toBe(true);
      const first = boxes[1]!;
      expect(await axeViolations(element)).toEqual([]);

      // Décocher une lecture : le visionnage ne l'est plus, l'autre lecture reste cochée.
      first.click();
      await fixture.whenStable();
      expect(watchBox().checked).toBe(false);
      expect(element.textContent).toContain('1 lecture sélectionnée');

      // La recocher : toutes les lectures le sont, le visionnage entier redevient coché.
      first.click();
      await fixture.whenStable();
      expect(watchBox().checked).toBe(true);
      expect(element.textContent).toContain('1 visionnage sélectionné (2 lectures)');

      first.click();
      await fixture.whenStable();
      [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Masquer'))!.click();
      const hide = http.expectOne('api/v1/history/hide');
      expect(hide.request.body).toEqual({ ids: [12], hidden: true });
      hide.flush({ updated: 1 });
      await flush(fixture);
      expect(element.textContent).not.toContain('sélectionnée');
    });

    it('n’envoie rien si la suppression est annulée', async () => {
      answerConfirmations(false);
      const { fixture, element } = await render();
      element.querySelector<HTMLElement>('tbody tr p-tablecheckbox input')!.click();
      await fixture.whenStable();
      [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Supprimer définitivement'))!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      http.expectNone('api/v1/history/delete');
      expect(element.textContent).toContain('1 visionnage sélectionné');
    });
  });

  describe('appareil d’un visionnage repris', () => {
    const SALON = { id: 'device-1', name: 'Salon' };
    const rowOf = (...devices: ({ id: string; name: string } | null)[]) =>
      watchRow(watch('w1', devices.map((device, index) => playbackSession({ id: index + 1, device, client: device ? 'Jellyfin Web' : null }))));

    it('ignore les lectures sans appareil connu (rattrapage)', () => {
      expect(rowOf(SALON, null)).toMatchObject({ device: 'Salon', client: 'Jellyfin Web' });
      expect(rowOf(null, null)).toMatchObject({ device: '—', client: null });
    });

    it('« 2 appareils » seulement si les appareils connus diffèrent', () => {
      expect(rowOf(SALON, null, { id: 'device-2', name: 'Firefox' })).toMatchObject({ device: '2 appareils', client: null });
    });
  });
});
