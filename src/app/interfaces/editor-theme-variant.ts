/** Une variante (sombre ou claire) d'un thème inspiré d'un éditeur : couleurs de sa palette publiée. */
export interface EditorThemeVariant {
  /** Fond de l'éditeur : fond des cartes en sombre, de la page en clair. */
  background: string;
  /** Couleur du texte. */
  text: string;
  /** Couleur d'accentuation (quand le thème n'en propose pas plusieurs). */
  accent: string;
  /** Palette des graphiques, dans l'ordre du thème (7 couleurs au moins, pour les jours de la semaine). */
  chart: readonly string[];
}
