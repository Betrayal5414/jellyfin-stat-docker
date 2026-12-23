import type { PaletteShade } from './palette-shade';

/**
 * Gammes appliquées au preset d'Optimus : couleur d'accentuation (une gamme, celle du mode en cours) et
 * surface (une gamme par mode ; la nuance 0 est le blanc des cartes en clair, le texte en sombre).
 * Valeurs : couleurs hexadécimales, ou renvois aux palettes d'Aura (`{violet.500}`).
 */
export interface ThemeScales {
  primary: Record<PaletteShade, string>;
  surface: { light: Record<'0' | PaletteShade, string>; dark: Record<'0' | PaletteShade, string> };
}
