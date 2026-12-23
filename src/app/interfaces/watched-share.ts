/** Part regardée d'une lecture ou d'un visionnage (colonne « Regardé » de l'historique). */
export interface WatchedShare {
  /** Pourcentage, de 0 à 100. */
  percent: number;
  /** Estimée : temps joué ÷ durée, faute de position (import Jellystat, rattrapage). */
  estimated: boolean;
}
