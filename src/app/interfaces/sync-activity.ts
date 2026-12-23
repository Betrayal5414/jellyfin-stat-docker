/** Alerte en tête de Paramètres → Synchronisation : tâche en cours, en attente, ou dernier échec. */
export interface SyncActivity {
  severity: 'info' | 'warn' | 'error';
  /** Classe de l'icône Tabler (`ti ti-…`). */
  icon: string;
  text: string;
}
