/** Chiffres bruts d'une entrée de répartition, avant le choix de la mesure. */
export interface ShareSource {
  label: string;
  /** Nombre de visionnages ou de lectures, selon la répartition. */
  count: number;
  totalPlayMs: number;
  /** Valeur inconnue (« Inconnue ») : dessinée en gris, toujours en dernier. */
  unknown?: boolean;
  /** Couleur imposée dans la barre empilée (films et épisodes). */
  color?: string;
}
