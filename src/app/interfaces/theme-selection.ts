import type { EditorTheme } from './editor-theme';
import type { PrimaryPalette } from './primary-palette';
import type { SurfacePalette } from './surface-palette';

/** Thème appliqué : couleur et surface d'Aura, ou thème d'éditeur (avec l'accent choisi s'il en propose). */
export interface ThemeSelection {
  primary: PrimaryPalette;
  surface: SurfacePalette;
  editor: EditorTheme | null;
  accent: string | null;
}
