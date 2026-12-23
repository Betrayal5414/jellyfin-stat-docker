import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { CatalogResponse, ItemDetailResponse } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { SERIES, mediaRef, seriesDetail, seriesEpisodes } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { MediaMerge, episodeGroups, mediaLink } from './media-merge';

const NEW_SERIES = 'd9'.padEnd(32, '0');
const OTHER = 'd8'.padEnd(32, '0');

const deletedSeries = (overrides: Partial<ItemDetailResponse> = {}): ItemDetailResponse => ({
  ...seriesDetail(),
  media: mediaRef({ id: SERIES, name: 'L’impératrice remariée', type: 'Series', archived: true }),
  ...overrides,
});

const candidates = (): CatalogResponse => ({
  period: { from: null, to: null, since: null, timezone: 'Europe/Paris' },
  total: 3,
  items: [
    { media: mediaRef({ id: SERIES, name: 'L’impératrice remariée', type: 'Series' }), dateCreated: null, watchCount: 0, totalPlayMs: 0, userCount: 0, lastWatchedAt: null },
    { media: mediaRef({ id: NEW_SERIES, name: 'L’Impératrice remariée', type: 'Series', productionYear: 2026 }), dateCreated: null, watchCount: 3, totalPlayMs: 0, userCount: 1, lastWatchedAt: null },
    { media: mediaRef({ id: OTHER, name: 'Une autre série', type: 'Series', productionYear: null }), dateCreated: null, watchCount: 0, totalPlayMs: 0, userCount: 0, lastWatchedAt: null },
  ],
});

describe('mediaLink', () => {
  it('donne l’adresse de la fiche selon le type', () => {
    expect(mediaLink({ id: 'f', type: 'Movie', seriesId: null })).toEqual(['/films', 'f']);
    expect(mediaLink({ id: 's', type: 'Series', seriesId: null })).toEqual(['/series', 's']);
    expect(mediaLink({ id: 'e', type: 'Episode', seriesId: 's' })).toEqual(['/series', 's', 'episodes', 'e']);
    expect(mediaLink({ id: 'k', type: 'Season', seriesId: 's' })).toEqual(['/series', 's']);
  });
});

describe('episodeGroups', () => {
  it('groupe les épisodes présents par saison, numérotés', () => {
    const response = seriesEpisodes();
    response.seasons[0]!.episodes[2] = { ...response.seasons[0]!.episodes[2]!, archived: true };
    expect(episodeGroups(response)).toEqual([
      { label: 'Saison 1', items: [{ label: '1. Épisode 1', value: 'e1'.padEnd(32, '0') }, { label: '2. Épisode 2', value: 'e2'.padEnd(32, '0') }] },
    ]);
  });
});

describe('MediaMerge', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MediaMerge],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render(detail: ItemDetailResponse) {
    const fixture = TestBed.createComponent(MediaMerge);
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const button = (root: ParentNode, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label))!;

  it('n’affiche rien pour un média présent dans Jellyfin', async () => {
    const { element } = await render(seriesDetail());
    expect(element.textContent?.trim()).toBe('');
  });

  it('renvoie vers la fiche qui remplace un média déjà rattaché, sans violation AXE', async () => {
    const { element } = await render(deletedSeries({ replacedBy: { id: NEW_SERIES, name: 'L’Impératrice remariée', type: 'Series', seriesId: null } }));
    const link = element.querySelector('a');
    expect(link?.getAttribute('href')).toBe(`/series/${NEW_SERIES}`);
    expect(link?.textContent).toContain('la nouvelle fiche « L’Impératrice remariée »');
    expect(element.querySelector('button')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('cherche la nouvelle fiche, fusionne, puis l’ouvre', async () => {
    const { fixture, element } = await render(deletedSeries());
    button(element, 'Fusionner avec').click();
    // Pas de whenStable : la recherche reste en attente jusqu'à sa réponse.
    TestBed.tick();

    const search = http.expectOne((r) => r.url === 'api/v1/items');
    expect(search.request.params.get('type')).toBe('Series');
    expect(search.request.params.get('q')).toBe('L’impératrice remariée');
    search.flush(candidates());
    await fixture.whenStable();

    // La fiche supprimée elle-même n'est pas proposée.
    const labels = [...dialog()!.querySelectorAll('label[for^="fusion-"]')].map((label) => [...label.querySelectorAll(':scope > span')].map((span) => span.textContent?.trim()).join(' '));
    expect(labels).toEqual(['L’Impératrice remariée 2026', 'Une autre série']);
    expect(button(dialog()!, 'Fusionner').disabled).toBe(true);
    expect(await axeViolations(dialog()!)).toEqual([]);

    dialog()!.querySelector<HTMLInputElement>(`#fusion-${NEW_SERIES}`)!.click();
    await fixture.whenStable();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const toast = vi.spyOn(TestBed.inject(MessageService), 'add');
    button(dialog()!, 'Fusionner').click();
    const merge = http.expectOne(`api/v1/items/${SERIES}/merge`);
    expect(merge.request.method).toBe('POST');
    expect(merge.request.body).toEqual({ targetId: NEW_SERIES });
    merge.flush({ movedSessions: 4, unmatchedSessions: 1 });
    await fixture.whenStable();

    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', detail: expect.stringContaining('4 lectures rattachées à « L’Impératrice remariée ». 1 lecture reste') }));
    expect(navigate).toHaveBeenCalledWith(['/series', NEW_SERIES]);
  });

  it('fiche minimale de l’import : le dit, puis fusionne un épisode en choisissant la série puis l’épisode, sans violation AXE', async () => {
    const PH_EPISODE = 'f3'.padEnd(32, '0');
    const imported: ItemDetailResponse = {
      ...seriesDetail(),
      media: mediaRef({ id: PH_EPISODE, name: 'Épisode 4', type: 'Episode', seriesId: 'f1'.padEnd(32, '0'), isPlaceholder: true, archived: false }),
      series: { id: 'f1'.padEnd(32, '0'), name: 'Fallout' },
    };
    const { fixture, element } = await render(imported);
    expect(element.textContent).toContain('Fiche venue de l’import Jellystat');
    button(element, 'Fusionner avec').click();
    TestBed.tick();
    // On cherche d'abord la série, sous le nom de la série de l'épisode.
    const search = http.expectOne((r) => r.url === 'api/v1/items');
    expect([search.request.params.get('type'), search.request.params.get('q')]).toEqual(['Series', 'Fallout']);
    search.flush(candidates());
    await fixture.whenStable();
    expect(dialog()?.querySelector('[role="heading"], .p-dialog-title')?.textContent).toContain('Fusionner avec un autre épisode');
    dialog()!.querySelector<HTMLInputElement>(`#fusion-${NEW_SERIES}`)!.click();
    TestBed.tick();
    http.expectOne(`api/v1/items/${NEW_SERIES}/episodes`).flush(seriesEpisodes());
    await fixture.whenStable();
    // Série choisie, épisode pas encore : « Fusionner » reste désactivé.
    expect(button(dialog()!, 'Fusionner').disabled).toBe(true);
    expect(dialog()!.querySelector('#fusion-episode-titre')?.textContent).toBe('Épisode');
    // Épisodes présents, groupés par saison.
    const episodes = [...dialog()!.querySelectorAll<HTMLElement>('[role="option"]:not(.p-listbox-option-group)')];
    expect(episodes.map((option) => option.textContent?.trim())).toEqual(['1. Épisode 1', '2. Épisode 2', '3. Épisode 3']);
    expect(await axeViolations(dialog()!)).toEqual([]);

    episodes[1]!.click();
    await fixture.whenStable();
    expect(button(dialog()!, 'Fusionner').disabled).toBe(false);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button(dialog()!, 'Fusionner').click();
    const merge = http.expectOne(`api/v1/items/${PH_EPISODE}/merge`);
    expect(merge.request.body).toEqual({ targetId: 'e2'.padEnd(32, '0') });
    merge.flush({ movedSessions: 1, unmatchedSessions: 0 });
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/series', NEW_SERIES, 'episodes', 'e2'.padEnd(32, '0')]);
  });

  it('fiche minimale déjà rattachée : renvoie vers la fiche actuelle', async () => {
    const { element } = await render(
      deletedSeries({
        media: mediaRef({ id: SERIES, name: 'Fallout', type: 'Series', isPlaceholder: true, archived: false }),
        replacedBy: { id: NEW_SERIES, name: 'Fallout', type: 'Series', seriesId: null },
      }),
    );
    expect(element.textContent).toContain('Cette fiche venait de l’import Jellystat');
    expect(element.querySelector('a')?.getAttribute('href')).toBe(`/series/${NEW_SERIES}`);
  });

  it('affiche le refus du serveur dans la fenêtre', async () => {
    const { fixture, element } = await render(deletedSeries());
    button(element, 'Fusionner avec').click();
    // Pas de whenStable : la recherche reste en attente jusqu'à sa réponse.
    TestBed.tick();
    http.expectOne((r) => r.url === 'api/v1/items').flush(candidates());
    await fixture.whenStable();
    dialog()!.querySelector<HTMLInputElement>(`#fusion-${OTHER}`)!.click();
    await fixture.whenStable();
    button(dialog()!, 'Fusionner').click();
    http
      .expectOne(`api/v1/items/${SERIES}/merge`)
      .flush({ error: { code: 'CONFLICT', message: 'La destination doit être un média présent dans Jellyfin.' } }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(dialog()?.textContent).toContain('La destination doit être un média présent dans Jellyfin.');
  });
});
