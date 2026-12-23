import type { PrimaryPalette } from '../../interfaces/primary-palette';
import type { SurfacePalette } from '../../interfaces/surface-palette';
import type { UiTheme } from '../../interfaces/ui-theme';
import { SURFACE_PALETTES, PRIMARY_PALETTES } from './palettes';

/** Clé de stockage des thèmes proposés dans le menu de la barre haute. */
export const MENU_THEMES_STORAGE_KEY = 'jfs-theme-menu';
/** Clé de stockage des thèmes enregistrés par l'utilisateur (tableau JSON). */
export const CUSTOM_THEMES_STORAGE_KEY = 'jfs-custom-themes';
/** Longueur maximale du nom d'un thème enregistré. */
export const THEME_NAME_MAX_LENGTH = 30;

/**
 * Thèmes prêts à l'emploi (Paramètres → Apparence et menu de la barre haute). Le premier reprend
 * les couleurs par défaut (violet et slate). Tout autre mélange reste possible : « Personnalisé ».
 */
export const UI_THEMES: readonly UiTheme[] = [
  { id: 'twilight', name: 'Twilight', primary: 'violet', surface: 'slate' },
  { id: 'forest', name: 'Forest', primary: 'emerald', surface: 'zinc' },
  { id: 'ocean', name: 'Ocean', primary: 'blue', surface: 'slate' },
  { id: 'seafoam', name: 'Seafoam', primary: 'teal', surface: 'gray' },
  { id: 'desert', name: 'Desert', primary: 'amber', surface: 'stone' },
  { id: 'raspberry', name: 'Raspberry', primary: 'rose', surface: 'neutral' },
  { id: 'midnight', name: 'Midnight', primary: 'indigo', surface: 'zinc' },
  { id: 'glacier', name: 'Glacier', primary: 'cyan', surface: 'slate' },
  { id: 'orchid', name: 'Orchid', primary: 'fuchsia', surface: 'slate' },
  { id: 'ember', name: 'Ember', primary: 'orange', surface: 'stone' },
  { id: 'moss', name: 'Moss', primary: 'green', surface: 'gray' },
  { id: 'azure', name: 'Azure', primary: 'sky', surface: 'zinc' },
  // Avec les nouvelles surfaces (18/12/2026).
  { id: 'heather', name: 'Heather', primary: 'purple', surface: 'mauve' },
  { id: 'harbor', name: 'Harbor', primary: 'cyan', surface: 'mist' },
  { id: 'grove', name: 'Grove', primary: 'lime', surface: 'olive' },
  { id: 'cocoa', name: 'Cocoa', primary: 'orange', surface: 'taupe' },
  { id: 'abyss', name: 'Abyss', primary: 'blue', surface: 'ink' },
  { id: 'velvet', name: 'Velvet', primary: 'pink', surface: 'plum' },
  { id: 'spruce', name: 'Spruce', primary: 'emerald', surface: 'pine' },
  { id: 'dune', name: 'Dune', primary: 'amber', surface: 'sand' },
  { id: 'blush', name: 'Blush', primary: 'rose', surface: 'ashrose' },
];

/** Thèmes du menu par défaut : six thèmes de l'application, Dracula et Nord (maquette des thèmes). */
export const DEFAULT_MENU_THEMES: readonly string[] = ['twilight', 'forest', 'ocean', 'seafoam', 'desert', 'raspberry', 'dracula', 'nord'];

/** Thème qui correspond à une couleur et une surface (le premier de la liste), ou `null` : « Personnalisé ». */
export function findUiTheme(themes: readonly UiTheme[], primary: PrimaryPalette, surface: SurfacePalette): UiTheme | null {
  return themes.find((theme) => theme.primary === primary && theme.surface === surface) ?? null;
}

/**
 * Lit les thèmes du menu (identifiants séparés par des virgules), dans l'ordre de `known` (tous les
 * thèmes de la liste). Rien de mémorisé, ou stockage indisponible : ceux par défaut. Une liste vide reste
 * vide ; un identifiant inconnu est ignoré.
 */
export function readStoredMenuThemes(storage: Storage | null, known: readonly string[]): readonly string[] {
  try {
    const stored = storage?.getItem(MENU_THEMES_STORAGE_KEY);
    if (stored === null || stored === undefined) return known.filter((id) => DEFAULT_MENU_THEMES.includes(id));
    const ids = new Set(stored.split(','));
    return known.filter((id) => ids.has(id));
  } catch {
    return known.filter((id) => DEFAULT_MENU_THEMES.includes(id));
  }
}

const isAccent = (value: unknown): value is PrimaryPalette => PRIMARY_PALETTES.some((option) => option.name === value);
const isSurface = (value: unknown): value is SurfacePalette => SURFACE_PALETTES.some((option) => option.name === value);

/**
 * Lit les thèmes enregistrés (tableau JSON de `{ id, name, primary, surface }`). Une entrée mal formée est
 * ignorée ; rien de lisible, ou stockage indisponible : aucun thème.
 */
export function readStoredCustomThemes(storage: Storage | null): readonly UiTheme[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(CUSTOM_THEMES_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: Partial<Record<keyof UiTheme, unknown>>) => {
      const { id, name, primary, surface } = entry ?? {};
      if (typeof id !== 'string' || typeof name !== 'string' || !name.trim() || !isAccent(primary) || !isSurface(surface)) return [];
      return [{ id, name: name.trim().slice(0, THEME_NAME_MAX_LENGTH), primary, surface, custom: true }];
    });
  } catch {
    return [];
  }
}
