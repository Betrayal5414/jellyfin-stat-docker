import type { EditorTheme } from '../../interfaces/editor-theme';
import type { ThemeScales } from '../../interfaces/theme-scales';
import type { ThemeSelection } from '../../interfaces/theme-selection';
import { editorPrimaryScale, editorSurfaceScales, findEditorTheme } from './editor-themes';
import { DEFAULT_PRIMARY, DEFAULT_SURFACE, PRIMARY_PALETTES, PRIMARY_STORAGE_KEY, SURFACE_PALETTES, SURFACE_STORAGE_KEY, primaryTokens, readStoredPalette, surfaceTokens } from './palettes';

/** Clé du mode (light, dark ou system), lue aussi par le script de index.html avant le premier affichage. */
export const THEME_STORAGE_KEY = 'jfs-theme';
/** Thème d'éditeur choisi (identifiant ; absent : thème de l'application). */
export const EDITOR_THEME_STORAGE_KEY = 'jfs-theme-editor';
/** Accent choisi pour chaque thème d'éditeur qui en propose plusieurs (objet JSON identifiant → accent). */
export const EDITOR_ACCENTS_STORAGE_KEY = 'jfs-theme-editor-accents';

/**
 * Gammes du preset pour un thème et un mode. Thème de l'application : renvois aux palettes d'Aura, les
 * mêmes dans les deux modes. Thème d'éditeur : nuances calculées ; l'accent dépend du mode (Optimus n'a
 * qu'une gamme primaire, remplacée à chaque changement de mode).
 */
export function themeScales(selection: ThemeSelection, dark: boolean): ThemeScales {
  const { editor } = selection;
  if (!editor) {
    const surface = surfaceTokens(selection.surface);
    return { primary: primaryTokens(selection.primary), surface: { light: surface, dark: surface } };
  }
  return { primary: editorPrimaryScale(editor, selection.accent, dark), surface: editorSurfaceScales(editor) };
}

/** Lit l'accent mémorisé de chaque thème d'éditeur ; rien de lisible : aucun. */
export function readStoredEditorAccents(storage: Storage | null): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(EDITOR_ACCENTS_STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
}

/** Thème mémorisé dans ce navigateur ; stockage indisponible ou valeur inconnue : violet et slate. */
export function readStoredSelection(storage: Storage | null): ThemeSelection {
  let editor: EditorTheme | null = null;
  try {
    editor = findEditorTheme(storage?.getItem(EDITOR_THEME_STORAGE_KEY));
  } catch {
    editor = null;
  }
  return {
    primary: readStoredPalette(storage, PRIMARY_STORAGE_KEY, PRIMARY_PALETTES, DEFAULT_PRIMARY),
    surface: readStoredPalette(storage, SURFACE_STORAGE_KEY, SURFACE_PALETTES, DEFAULT_SURFACE),
    editor,
    accent: editor ? (readStoredEditorAccents(storage)[editor.id] ?? null) : null,
  };
}

/** Affichage sombre au démarrage : mode sombre (par défaut), ou « Système » sur un appareil réglé en sombre. */
export function readStartupDark(storage: Storage | null, view: { matchMedia?: (query: string) => MediaQueryList } | null): boolean {
  let mode: string | null = null;
  try {
    mode = storage?.getItem(THEME_STORAGE_KEY) ?? null;
  } catch {
    mode = null;
  }
  if (mode === 'light') return false;
  if (mode === 'system') return view?.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  return true;
}

/** Gammes du thème mémorisé, lues au démarrage pour construire le preset sans flash. */
export function readStartupScales(storage: Storage | null = safeLocalStorage(), view: Window | null = globalThis.window ?? null): ThemeScales {
  return themeScales(readStoredSelection(storage), readStartupDark(storage, view));
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
