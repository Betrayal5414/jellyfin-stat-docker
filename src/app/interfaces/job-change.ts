import type { SyncJobDto, UpdateSyncJobRequest } from '@contracts';

/** Réglage d'une tâche planifiée modifié dans la liste (téléphone et tablette). */
export interface JobChange {
  job: SyncJobDto;
  patch: UpdateSyncJobRequest;
}
