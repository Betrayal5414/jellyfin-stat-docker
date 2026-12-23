/** Couleurs de la vignette « Aa » d'un thème, dans un mode : fond, lettres (accent), liseré. */
export interface ThemeLook {
  tile: string;
  accent: string;
  /** Liseré en clair (une vignette blanche sur fond blanc disparaîtrait) ; `null` en sombre. */
  border: string | null;
}
