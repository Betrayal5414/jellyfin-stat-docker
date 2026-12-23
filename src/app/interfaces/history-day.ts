import type { HistoryWatchRow } from './history-watch-row';

/** Visionnages d'un même jour dans la liste de l'historique sur téléphone et tablette. */
export interface HistoryDay {
  key: string;
  /** « Jeudi 17 décembre » ; `null` quand la liste n'est pas triée par date (un seul groupe, sans titre). */
  label: string | null;
  rows: HistoryWatchRow[];
}
