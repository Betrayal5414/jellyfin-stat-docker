import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { HistoryState } from '../history-state';
import { HistoryFilterSheet } from './history-filter-sheet';

describe('historique sur téléphone : filtres et tri', () => {
  beforeEach(() => localStorage.clear());

  async function open(prepare: (state: HistoryState) => void = () => {}) {
    TestBed.configureTestingModule({ imports: [HistoryFilterSheet], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    const state = TestBed.inject(HistoryState);
    prepare(state);
    const fixture = TestBed.createComponent(HistoryFilterSheet);
    fixture.componentRef.setInput('values', { users: [], clients: ['Jellyfin Web'], playMethods: ['Transcode'] });
    fixture.componentRef.setInput('visible', true);
    TestBed.tick();
    for (const request of TestBed.inject(HttpTestingController).match('api/v1/libraries')) request.flush({ period: { from: null, to: null, since: null, timezone: 'Europe/Paris' }, items: [] });
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const press = async (label: string) => {
      [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent)?.trim() === label)!.click();
      await fixture.whenStable();
    };
    return { fixture, state, dialog, press };
  }

  it('n’applique les choix qu’avec « Appliquer », sans violation AXE', async () => {
    const { fixture, state, dialog, press } = await open((history) => history.table.update((table) => ({ ...table, first: 100 })));
    expect(await axeViolations(dialog)).toEqual([]);
    // Le nom du média n'est proposé que s'il est déjà réglé (depuis un écran large).
    expect(dialog.querySelector('#media-mobile')).toBeNull();

    dialog.querySelector<HTMLInputElement>('#courtes-mobile')!.click();
    (fixture.componentInstance as unknown as { sort: { set(value: string): void } }).sort.set('user:1');
    await fixture.whenStable();
    expect(state.filters().includeShort).toBe(false);

    await press('Appliquer');
    expect(state.filters().includeShort).toBe(true);
    expect(state.table()).toEqual({ first: 0, rows: 50, sortField: 'user', sortOrder: 1 });
    expect(fixture.componentInstance.visible()).toBe(false);
  });

  it('abandonne les choix si le panneau est fermé autrement', async () => {
    const { fixture, state, dialog, press } = await open();
    dialog.querySelector<HTMLInputElement>('#masquees-mobile')!.click();
    await press('Fermer sans appliquer');
    expect(state.filters().includeHidden).toBe(false);
    expect((fixture.componentInstance as unknown as { draft(): { includeHidden: boolean } }).draft().includeHidden).toBe(false);
  });

  it('« Tout effacer » garde la recherche, le tri et le nombre de lignes', async () => {
    const { state, dialog, press } = await open((history) => {
      history.setFilters({ search: 'alice', client: 'Jellyfin Web', mediaSearch: 'froid' });
      history.table.set({ first: 0, rows: 25, sortField: 'item', sortOrder: 1 });
    });
    expect(dialog.querySelector<HTMLInputElement>('#media-mobile')!.value).toBe('froid');
    await press('Tout effacer');
    expect(state.filters()).toMatchObject({ search: 'alice', client: null, mediaSearch: '' });
    expect(state.table()).toEqual({ first: 0, rows: 25, sortField: 'item', sortOrder: 1 });
  });
});
