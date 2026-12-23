import { TestBed } from '@angular/core/testing';
import { DEFAULT_TABLE_STATE, HISTORY_STORAGE_KEY, HistoryState, defaultHistoryFilters, readStoredHistory } from './history-state';

const USER = 'b1'.padEnd(32, '0');
const LIBRARY = 'f1'.padEnd(32, '0');

describe('HistoryState : filtres mémorisés dans le navigateur', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('enregistre filtres, tri et nombre de lignes, sans la page ni la recherche du haut, puis les relit après un rafraîchissement', () => {
    const state = TestBed.inject(HistoryState);
    state.setFilter('search', 'recherche du haut');
    state.setFilter('userIds', [USER]);
    state.setFilter('mediaSearch', 'froid');
    state.setFilter('includeShort', true);
    state.table.set({ first: 100, rows: 25, sortField: 'playDuration', sortOrder: 1 });
    TestBed.tick();
    expect(JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY)!).table).toEqual({ rows: 25, sortField: 'playDuration', sortOrder: 1 });

    expect(JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY)!).filters.search).toBeUndefined();

    // Nouveau chargement de la page : un nouveau service relit le stockage, à la première page, sans recherche.
    TestBed.resetTestingModule();
    const reloaded = TestBed.inject(HistoryState);
    expect(reloaded.filters()).toEqual({ ...defaultHistoryFilters(), userIds: [USER], mediaSearch: 'froid', includeShort: true });
    expect(reloaded.table()).toEqual({ first: 0, rows: 25, sortField: 'playDuration', sortOrder: 1 });
  });

  it('écarte les valeurs abîmées ou inconnues, champ par champ', () => {
    const storage = { getItem: () => JSON.stringify({
      filters: { search: 42, userIds: [USER, 'pas-un-id', 7], libraryId: LIBRARY, client: '', playMethod: 'Transcode', includeHidden: 'oui' },
      table: { first: 300, rows: 1000, sortField: 'titre', sortOrder: 1 },
    }) };
    expect(readStoredHistory(storage)).toEqual({
      filters: { ...defaultHistoryFilters(), userIds: [USER], libraryId: LIBRARY, playMethod: 'Transcode' },
      table: { ...DEFAULT_TABLE_STATE, sortOrder: 1 },
    });
  });

  it('repart des valeurs par défaut sans stockage, ou si son contenu est illisible', () => {
    const defaults = { filters: defaultHistoryFilters(), table: DEFAULT_TABLE_STATE };
    expect(readStoredHistory(null)).toEqual(defaults);
    expect(readStoredHistory({ getItem: () => '{pas du json' })).toEqual(defaults);
    expect(readStoredHistory({ getItem: () => '"texte"' })).toEqual(defaults);
    expect(readStoredHistory({ getItem: () => { throw new Error('refusé'); } })).toEqual(defaults);
  });
});
