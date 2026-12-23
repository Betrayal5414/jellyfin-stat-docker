import type { SyncRunDto } from '@contracts';

/** Exécutions d'un même jour dans le journal de synchronisation sur téléphone et tablette. */
export interface RunDay {
  key: number;
  /** « Jeudi 17 décembre ». */
  label: string;
  runs: SyncRunDto[];
}
