import { Service, effect, signal } from '@angular/core';
import type { HistoryFilters } from '../../interfaces/history-filters';
import type { HistorySort, HistoryTableState } from '../../interfaces/history-table-state';

/** Clé de stockage des filtres, du tri et du nombre de lignes de l'historique (propre à ce navigateur). */
export const HISTORY_STORAGE_KEY = 'jfs-history';
/** Choix du nombre de lignes par page. */
export const ROWS_PER_PAGE = [25, 50, 100];

export const defaultHistoryFilters = (): HistoryFilters => ({
  search: '',
  userIds: [],
  libraryId: null,
  mediaSearch: '',
  client: null,
  playMethod: null,
  includeShort: false,
  includeHidden: false,
});

/** Nombre de filtres réglés, hors recherche du haut (pastille du bouton « Filtres » sur téléphone). */
export function activeFilterCount(filters: HistoryFilters): number {
  return [filters.userIds.length > 0, filters.libraryId !== null, filters.mediaSearch !== '', filters.client !== null, filters.playMethod !== null, filters.includeShort, filters.includeHidden].filter(Boolean).length;
}

export const DEFAULT_TABLE_STATE: HistoryTableState = { first: 0, rows: 50, sortField: 'startedAt', sortOrder: -1 };

const SORTS: readonly HistorySort[] = ['startedAt', 'playDuration', 'user', 'item'];
const JELLYFIN_ID = /^[0-9a-f]{32}$/;

const sameTable = (a: HistoryTableState, b: HistoryTableState) =>
  a.first === b.first && a.rows === b.rows && a.sortField === b.sortField && a.sortOrder === b.sortOrder;

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '');
const optionalText = (value: unknown, max: number): string | null => (typeof value === 'string' && value !== '' ? value.slice(0, max) : null);

/**
 * Filtres et tableau enregistrés dans ce navigateur, vérifiés champ par champ : une valeur absente,
 * abîmée ou d'une ancienne version prend sa valeur par défaut. Ni la page ni la recherche du haut ne
 * sont reprises : après un rafraîchissement, la liste repart de la première page, sans recherche.
 */
export function readStoredHistory(storage: Pick<Storage, 'getItem'> | null): { filters: HistoryFilters; table: HistoryTableState } {
  const defaults = { filters: defaultHistoryFilters(), table: DEFAULT_TABLE_STATE };
  let stored: unknown;
  try {
    stored = JSON.parse(storage?.getItem(HISTORY_STORAGE_KEY) ?? 'null');
  } catch {
    return defaults;
  }
  if (typeof stored !== 'object' || stored === null) return defaults;
  const { filters: f, table: t } = stored as { filters?: Record<string, unknown>; table?: Record<string, unknown> };
  const filters: HistoryFilters = f && typeof f === 'object'
    ? {
        // La recherche du haut n'est pas mémorisée (choix de l'utilisateur).
        search: '',
        userIds: Array.isArray(f['userIds']) ? f['userIds'].filter((id): id is string => typeof id === 'string' && JELLYFIN_ID.test(id)).slice(0, 100) : [],
        libraryId: typeof f['libraryId'] === 'string' && JELLYFIN_ID.test(f['libraryId']) ? f['libraryId'] : null,
        mediaSearch: text(f['mediaSearch'], 100),
        client: optionalText(f['client'], 255),
        playMethod: optionalText(f['playMethod'], 32),
        includeShort: f['includeShort'] === true,
        includeHidden: f['includeHidden'] === true,
      }
    : defaults.filters;
  const table: HistoryTableState = t && typeof t === 'object'
    ? {
        first: 0,
        rows: ROWS_PER_PAGE.includes(t['rows'] as number) ? (t['rows'] as number) : DEFAULT_TABLE_STATE.rows,
        sortField: SORTS.includes(t['sortField'] as HistorySort) ? (t['sortField'] as HistorySort) : DEFAULT_TABLE_STATE.sortField,
        sortOrder: t['sortOrder'] === 1 ? 1 : -1,
      }
    : defaults.table;
  return { filters, table };
}

function browserStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Filtres, page et tri de l'historique, conservés pendant la navigation : revenir du détail d'une
 * session retrouve la liste telle qu'elle était. Filtres, tri et nombre de lignes sont aussi mémorisés
 * dans ce navigateur (sauf la recherche du haut) : ils survivent à un rafraîchissement de la page.
 */
@Service()
export class HistoryState {
  private readonly stored = readStoredHistory(browserStorage());
  readonly filters = signal<HistoryFilters>(this.stored.filters);
  /** p-table renvoie parfois le même état : l'égalité évite une requête inutile. */
  readonly table = signal<HistoryTableState>(this.stored.table, { equal: sameTable });

  constructor() {
    effect(() => {
      const { first: _page, ...table } = this.table();
      const { search: _search, ...filters } = this.filters();
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify({ filters, table }));
      } catch {
        // Stockage plein ou refusé (navigation privée) : les choix valent pour la page en cours.
      }
    });
  }

  /** Change un filtre et revient à la première page. */
  setFilter<K extends keyof HistoryFilters>(key: K, value: HistoryFilters[K]): void {
    this.setFilters({ [key]: value });
  }

  /** Change plusieurs filtres d'un coup (entonnoir d'une colonne) et revient à la première page. */
  setFilters(changes: Partial<HistoryFilters>): void {
    this.filters.update((filters) => ({ ...filters, ...changes }));
    this.table.update((table) => ({ ...table, first: 0 }));
  }
}
