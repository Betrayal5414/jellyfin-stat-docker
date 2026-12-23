import type { EditorAccent } from './editor-accent';
import type { EditorThemeVariant } from './editor-theme-variant';

/**
 * Thème inspiré d'un éditeur de code : fond, texte, accent et palette des graphiques repris de sa
 * palette publiée. Ni couleur d'accentuation ni surface à choisir, sauf les accents qu'il propose.
 */
export interface EditorTheme {
  id: string;
  name: string;
  dark: EditorThemeVariant;
  /** Variante claire officielle ; absente : nuances claires calculées à partir de la variante sombre. */
  light: EditorThemeVariant | null;
  /** Accents au choix (Ayu, Catppuccin, Everforest, Monokai). */
  accents?: readonly EditorAccent[];
  /** Accent par défaut (le premier sinon). */
  defaultAccent?: string;
}
