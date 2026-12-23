/** Entrée d'une répartition (applications, méthodes de lecture, types de média). */
export interface ShareEntry {
  label: string;
  value: number;
  /** Détail affiché à droite (ex. « 12 lectures · 3 h 05 »). */
  detail: string;
  /**
   * Barre empilée : couleur imposée (ex. films et épisodes, comme dans le graphique d'activité).
   * Absente : couleur suivante de la palette des graphiques.
   */
  color?: string;
  /** Barre empilée : entrée sans valeur connue (« Inconnue »), dessinée en gris. */
  unknown?: boolean;
}
