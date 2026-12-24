import type { ChartColorMode } from '../../interfaces/chart-color-mode';
import type { PrimaryPalette } from '../../interfaces/primary-palette';
import { fromOklch, hueGap, similarColors, toOklch } from './color-math';
import { PRIMARY_PALETTES, paletteColor } from './palettes';

/** Clé de stockage des couleurs des graphiques : palette du thème ou dégradé (choix propre à ce navigateur). */
export const CHART_COLOR_MODE_STORAGE_KEY = 'jfs-chart-colors';
export const DEFAULT_CHART_COLOR_MODE: ChartColorMode = 'palette';
export const CHART_COLOR_MODES: readonly { id: ChartColorMode; name: string }[] = [
  { id: 'palette', name: $localize`Palette du thème` },
  { id: 'shades', name: $localize`Dégradé` },
];

/** Couleurs d'une palette de graphiques : 7, pour les jours de la semaine (6 groupes au plus ailleurs). */
export const CHART_PALETTE_SIZE = 7;

/** Gris d'une entrée inconnue (« Inconnue ») dans une répartition. */
export const UNKNOWN_GREY = { light: '#a3afc0', dark: '#7c8aa0' } as const;

/** Familles d'Aura dont la nuance 600 est trop claire sur blanc : la 700 la remplace en clair. */
const DEEP: ReadonlySet<PrimaryPalette> = new Set(['yellow', 'amber', 'lime']);

/** Nuance d'une famille d'Aura dans les graphiques : 400 en sombre, 600 en clair (700 pour jaune, ambre, citron vert). */
export function chartShade(name: PrimaryPalette, dark: boolean): string {
  return paletteColor(name, dark ? '400' : DEEP.has(name) ? '700' : '600');
}

const orders = new Map<PrimaryPalette, readonly PrimaryPalette[]>();

/**
 * Ordre des familles de la palette attitrée à un accent (thèmes de l'application) : l'accent, puis à
 * chaque place la famille d'Aura dont la teinte (nuance 500, en OKLCH) est la plus éloignée de celles déjà
 * prises. Les teintes chaudes et froides alternent, deux couleurs voisines ne se suivent pas.
 */
export function accentOrder(accent: PrimaryPalette): readonly PrimaryPalette[] {
  const known = orders.get(accent);
  if (known) return known;
  const hueOf = (name: PrimaryPalette) => toOklch(paletteColor(name, '500'))[2];
  const chosen: PrimaryPalette[] = [accent];
  while (chosen.length < CHART_PALETTE_SIZE) {
    let best: PrimaryPalette | null = null;
    let bestGap = -1;
    for (const { name } of PRIMARY_PALETTES) {
      if (chosen.includes(name)) continue;
      const gap = Math.min(...chosen.map((taken) => hueGap(hueOf(name), hueOf(taken))));
      if (gap > bestGap + 1e-6) {
        best = name;
        bestGap = gap;
      }
    }
    chosen.push(best!);
  }
  orders.set(accent, chosen);
  return chosen;
}

/** Palette attitrée à un accent, dans un mode. */
export function accentPalette(accent: PrimaryPalette, dark: boolean): string[] {
  return accentOrder(accent).map((name) => chartShade(name, dark));
}

/**
 * Palette d'un thème d'éditeur réordonnée à partir de l'accent choisi, comme celle d'un thème de
 * l'application : l'accent, puis la première couleur qui ne lui ressemble pas (celle des séries), puis le
 * reste dans l'ordre du thème, sans la couleur que l'accent remplace (la plus proche de lui en teinte).
 */
export function accentFirst(chart: readonly string[], accent: string): string[] {
  const gap = (hex: string) => hueGap(toOklch(hex)[2], toOklch(accent)[2]);
  const rest = [...chart];
  const own = rest.reduce((best, hex, index) => (similarColors(hex, accent) && (best < 0 || gap(hex) < gap(rest[best]!)) ? index : best), -1);
  if (own >= 0) rest.splice(own, 1);
  const far = rest.findIndex((hex) => !similarColors(hex, accent));
  if (far > 0) rest.unshift(...rest.splice(far, 1));
  return [accent, ...rest];
}

/**
 * Dégradé de l'accent pour `count` groupes : même teinte, de l'accent vers le clair (mode sombre) ou le
 * foncé (mode clair), la saturation baissant vers l'extrémité. L'écart entre nuances dépend du nombre de
 * groupes : avec deux, elles sont aux deux bouts.
 */
export function shadeRamp(accent: string, dark: boolean, count: number): string[] {
  if (count <= 1) return [accent];
  const [lightness, chroma, hue] = toOklch(accent);
  const end = dark ? 0.96 : 0.3;
  return Array.from({ length: count }, (_, index) => {
    if (index === 0) return accent;
    const t = index / (count - 1);
    return fromOklch([lightness + (end - lightness) * t, chroma * (1 - 0.55 * t), hue]);
  });
}
