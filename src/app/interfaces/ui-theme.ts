import type { PrimaryPalette } from './primary-palette';
import type { SurfacePalette } from './surface-palette';

/** Thème de l'interface : une couleur d'accentuation et une surface d'Aura, sous un nom. */
export interface UiTheme {
  id: string;
  name: string;
  primary: PrimaryPalette;
  surface: SurfacePalette;
  /** Thème enregistré par l'utilisateur (Paramètres → Apparence), qu'il peut renommer ou supprimer. */
  custom?: boolean;
}
