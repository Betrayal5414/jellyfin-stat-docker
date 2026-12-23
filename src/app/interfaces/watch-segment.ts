/** Partie regardée d'un média (toutes lectures confondues), sur la frise de la boîte « Détail d'un visionnage ». */
export interface WatchSegment {
  /** Début et largeur du segment, en % de la durée du média. */
  left: number;
  width: number;
}
