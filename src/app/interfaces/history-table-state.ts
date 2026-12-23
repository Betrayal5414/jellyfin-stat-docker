/** Colonnes de tri de l'historique (paramètre `sort` de `GET /history`). */
export type HistorySort = 'startedAt' | 'playDuration' | 'user' | 'item';

/** Page et tri du tableau de l'historique. */
export interface HistoryTableState {
  first: number;
  rows: number;
  sortField: HistorySort;
  /** 1 = croissant, -1 = décroissant (convention de p-table). */
  sortOrder: 1 | -1;
}
