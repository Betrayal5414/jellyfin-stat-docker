/** Palette proposée dans le menu des couleurs : nom Aura, libellé français et teinte de la pastille. */
export interface PaletteOption<T extends string> {
  name: T;
  label: string;
  /** Nuance 500 de la palette (couleur de la pastille). */
  swatch: string;
}
