/** Couleur d'accentuation proposée par un thème d'éditeur (Catppuccin, Ayu…), en sombre et en clair. */
export interface EditorAccent {
  id: string;
  /** Nom de la couleur dans le thème (anglais, comme le thème). */
  name: string;
  dark: string;
  light: string;
}
