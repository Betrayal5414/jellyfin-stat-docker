/** Étape affichée par `app-progress-steps` : numéro (à partir de 1), libellé et état. */
export interface ProgressStep {
  value: number;
  label: string;
  state: 'done' | 'active' | 'failed' | 'todo';
  /** État en toutes lettres, lu par les lecteurs d'écran (« terminé », « en cours »…). */
  stateText: string;
}
