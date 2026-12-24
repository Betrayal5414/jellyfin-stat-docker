import Aura from '@openng/optimus-ui-themes/aura';
import type { PaletteOption } from '../../interfaces/palette-option';
import type { PaletteShade } from '../../interfaces/palette-shade';
import type { PrimaryPalette } from '../../interfaces/primary-palette';
import type { SurfacePalette } from '../../interfaces/surface-palette';

/** Clés de stockage des palettes choisies (lues aussi au démarrage, avant le premier affichage). */
export const PRIMARY_STORAGE_KEY = 'jfs-theme-primary';
export const SURFACE_STORAGE_KEY = 'jfs-theme-surface';

export const DEFAULT_PRIMARY: PrimaryPalette = 'violet';
export const DEFAULT_SURFACE: SurfacePalette = 'slate';

/** Les onze nuances d'une palette, de la plus claire à la plus foncée. */
export const SHADES: readonly PaletteShade[] = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
type Shade = PaletteShade;

/** Surfaces qu'Aura n'a pas : leurs nuances sont écrites ici, et non des renvois à ses palettes. */
type ExtraSurface = Exclude<SurfacePalette, 'slate' | 'gray' | 'zinc' | 'neutral' | 'stone'>;

/**
 * Neuf surfaces de plus (18/12/2026, maquette « Apparence : nouvelles surfaces ») :
 * - mauve, mist, olive, taupe : gris teintés de Tailwind 4.3 (theme.css, oklch converti en hexadécimal) ;
 *   olive 500 foncé de 58 % à 56 % de clarté, pour que les textes secondaires du mode clair atteignent
 *   4,5:1 sur le blanc (4,63:1) ;
 * - ink, plum, pine, sand, ashrose : composées, la clarté et la saturation de slate (Tailwind) avec une
 *   autre teinte (275°, 320°, 170°, 80°, 15°), d'où les mêmes contrastes que slate.
 */
const EXTRA_SURFACES: Record<ExtraSurface, Record<Shade, string>> = {
  mauve: { '50': '#fafafa', '100': '#f3f1f3', '200': '#e7e4e7', '300': '#d7d0d7', '400': '#a89ea9', '500': '#79697b', '600': '#594c5b', '700': '#463947', '800': '#2a212c', '900': '#1d161e', '950': '#0c090c' },
  mist: { '50': '#f9fbfb', '100': '#f1f3f3', '200': '#e3e7e8', '300': '#d0d6d8', '400': '#9ca8ab', '500': '#67787c', '600': '#4b585b', '700': '#394447', '800': '#22292b', '900': '#161b1d', '950': '#090b0c' },
  olive: { '50': '#fbfbf9', '100': '#f4f4f0', '200': '#e8e8e3', '300': '#d8d8d0', '400': '#abab9c', '500': '#767661', '600': '#5b5b4b', '700': '#474739', '800': '#2b2b22', '900': '#1d1d16', '950': '#0c0c09' },
  taupe: { '50': '#fbfaf9', '100': '#f3f1f1', '200': '#e8e4e3', '300': '#d8d2d0', '400': '#aba09c', '500': '#7c6d67', '600': '#5b4f4b', '700': '#473c39', '800': '#2b2422', '900': '#1d1816', '950': '#0c0a09' },
  ink: { '50': '#f9fafc', '100': '#f2f4fb', '200': '#e4e7f3', '300': '#ced3e7', '400': '#969ec1', '500': '#687096', '600': '#4b5273', '700': '#373e5f', '800': '#212643', '900': '#111530', '950': '#04041c' },
  plum: { '50': '#fbf9fb', '100': '#f7f3f7', '200': '#ece5ed', '300': '#dbd0dd', '400': '#ab98af', '500': '#7f6a84', '600': '#5f4d63', '700': '#4b394f', '800': '#322235', '900': '#201124', '950': '#0e0311' },
  pine: { '50': '#f8faf9', '100': '#f1f6f4', '200': '#e0eae6', '300': '#c8d8d2', '400': '#8aa79c', '500': '#5b7b6f', '600': '#3e5b51', '700': '#2a473d', '800': '#142f26', '900': '#021d15', '950': '#000b05' },
  sand: { '50': '#fbfaf8', '100': '#f6f4f0', '200': '#ebe7e0', '300': '#dad3c7', '400': '#aa9e8a', '500': '#7e715b', '600': '#5e523f', '700': '#4a3e2b', '800': '#312715', '900': '#201605', '950': '#0e0600' },
  ashrose: { '50': '#fcf9f9', '100': '#f9f3f3', '200': '#efe5e5', '300': '#e1cfd0', '400': '#b59798', '500': '#89696b', '600': '#684c4d', '700': '#533839', '800': '#392123', '900': '#271012', '950': '#130204' },
};

/** Valeurs des palettes d'Aura (couleurs hexadécimales par nuance), et des surfaces ajoutées. */
const PRIMITIVE = { ...(Aura.primitive as unknown as Record<PrimaryPalette | SurfacePalette, Record<Shade, string>>), ...EXTRA_SURFACES };

/** Teinte d'une palette, pour les graphiques (Chart.js ne lit pas les variables CSS). */
export function paletteColor(name: PrimaryPalette | SurfacePalette, shade: Shade): string {
  return PRIMITIVE[name][shade];
}

const option = <T extends PrimaryPalette | SurfacePalette>(name: T, label: string): PaletteOption<T> => ({
  name,
  label,
  swatch: paletteColor(name, '500'),
});

/** Les 17 palettes d'Aura, dans l'ordre de leur définition. */
export const PRIMARY_PALETTES: readonly PaletteOption<PrimaryPalette>[] = [
  option('emerald', $localize`Émeraude`),
  option('green', $localize`Vert`),
  option('lime', $localize`Citron vert`),
  option('red', $localize`Rouge`),
  option('orange', $localize`Orange`),
  option('amber', $localize`Ambre`),
  option('yellow', $localize`Jaune`),
  option('teal', $localize`Sarcelle`),
  option('cyan', $localize`Cyan`),
  option('sky', $localize`Bleu ciel`),
  option('blue', $localize`Bleu`),
  option('indigo', $localize`Indigo`),
  option('violet', $localize`Violet`),
  option('purple', $localize`Pourpre`),
  option('fuchsia', $localize`Fuchsia`),
  option('pink', $localize`Rose`),
  option('rose', $localize`Rose vif`),
];

/** Les 14 surfaces : les 5 d'Aura, puis les 9 ajoutées. */
export const SURFACE_PALETTES: readonly PaletteOption<SurfacePalette>[] = [
  option('slate', $localize`Ardoise`),
  option('gray', $localize`Gris`),
  option('zinc', $localize`Zinc`),
  option('neutral', $localize`Neutre`),
  option('stone', $localize`Pierre`),
  option('mauve', $localize`Mauve`),
  option('mist', $localize`Brume`),
  option('olive', $localize`Olive`),
  option('taupe', $localize`Taupe`),
  option('ink', $localize`Encre`),
  option('plum', $localize`Prune`),
  option('pine', $localize`Sapin`),
  option('sand', $localize`Sable`),
  option('ashrose', $localize`Rose cendré`),
];

/** Jetons de la couleur primaire : chaque nuance renvoie à la palette choisie. */
export function primaryTokens(name: PrimaryPalette): Record<Shade, string> {
  return Object.fromEntries(SHADES.map((shade) => [shade, `{${name}.${shade}}`])) as Record<Shade, string>;
}

/** Jetons de surface : blanc pour la nuance 0, puis la palette choisie (valeurs pour une surface ajoutée). */
export function surfaceTokens(name: SurfacePalette): Record<'0' | Shade, string> {
  if (name in EXTRA_SURFACES) return { 0: '#ffffff', ...EXTRA_SURFACES[name as ExtraSurface] };
  return { 0: '#ffffff', ...(Object.fromEntries(SHADES.map((shade) => [shade, `{${name}.${shade}}`])) as Record<Shade, string>) };
}

/**
 * Lit une palette mémorisée ; une valeur inconnue ou un stockage indisponible (navigation privée,
 * réglages) donne la palette par défaut.
 */
export function readStoredPalette<T extends string>(storage: Storage | null, key: string, options: readonly PaletteOption<T>[], fallback: T): T {
  try {
    const stored = storage?.getItem(key);
    return options.find((candidate) => candidate.name === stored)?.name ?? fallback;
  } catch {
    return fallback;
  }
}
