/**
 * Calculs de couleur des thèmes et des graphiques : passage d'une couleur hexadécimale (#rrggbb) à
 * OKLCH (clarté, saturation, teinte en degrés) et retour, contraste WCAG, mélange. Fonctions pures.
 */

/** Clarté, saturation (chroma) et teinte (0 à 360°) d'une couleur, en OKLCH. */
export type Oklch = readonly [lightness: number, chroma: number, hue: number];

const toLinear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const rgb = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255) as [number, number, number];

export function toOklch(hex: string): Oklch {
  const [r, g, b] = rgb(hex).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [lightness, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

export function fromOklch([lightness, chroma, hue]: Oklch): string {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${linear
    .map((value) => {
      const clamped = Math.max(0, Math.min(1, value));
      const channel = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
      return Math.round(channel * 255).toString(16).padStart(2, '0');
    })
    .join('')}`;
}

const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(toLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Contraste WCAG entre deux couleurs (1 à 21). */
export function contrastRatio(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** Mélange de deux couleurs : `t` = part de la seconde (0 à 1). */
export function mixHex(a: string, b: string, t: number): string {
  const [ca, cb] = [rgb(a), rgb(b)];
  return `#${ca.map((channel, index) => Math.round((channel * (1 - t) + cb[index]! * t) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Écart entre deux teintes sur le cercle (0 à 180°). */
export function hueGap(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

/**
 * Deux couleurs « se ressemblent » : toutes deux colorées (saturation au-dessus de 0,04) et de teintes
 * écartées de moins de 30°. Sert à trouver la couleur des séries, qui doit se distinguer de l'accent.
 */
export function similarColors(a: string, b: string): boolean {
  const [, chromaA, hueA] = toOklch(a);
  const [, chromaB, hueB] = toOklch(b);
  return chromaA > 0.04 && chromaB > 0.04 && hueGap(hueA, hueB) < 30;
}

/**
 * Couleur lisible sur un fond : éclaircie (fond sombre) ou foncée (fond clair) par pas de clarté jusqu'à
 * un contraste de 3:1, sans changer de teinte. Inchangée si elle l'atteint déjà.
 */
export function readableOn(hex: string, background: string, dark: boolean): string {
  let [lightness, chroma, hue] = toOklch(hex);
  let out = hex;
  for (let step = 0; step < 40 && contrastRatio(out, background) < 3; step++) {
    lightness = Math.max(0, Math.min(1, lightness + (dark ? 0.02 : -0.02)));
    out = fromOklch([lightness, chroma, hue]);
  }
  return out;
}
