/** Un intervalle du média, en secondes depuis son début. */
export interface MediaRange {
  start: number;
  end: number;
}

/**
 * Parties d'un média lues pendant une lecture, d'après ses événements : vues, revues (vues deux
 * fois après un retour en arrière) et sautées (avance rapide) entre deux parties vues.
 */
export interface WatchedParts {
  seen: MediaRange[];
  again: MediaRange[];
  skipped: MediaRange[];
}
