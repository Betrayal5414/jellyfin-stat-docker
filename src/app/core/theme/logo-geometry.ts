import type { LogoBar } from '../../interfaces/logo-bar';
import type { LogoPoint } from '../../interfaces/logo-point';

/*
 * Logo « Reflet et temps total » (maquette « Logos Jellyfin Stat », piste 38) : cinq barres posées sur une
 * ligne, hauteurs 50, 80, 100, 70 et 55 %, leur reflet atténué en dessous, et par-dessus la courbe du temps
 * total avec un point par barre, comme sur le graphique de l'activité. Repère de 48 × 48 : barres de 4,48 de
 * large espacées de 2,4, de x = 8 à x = 40, pied à y = 31 ; reflet à partir de y = 33,5, au tiers de la
 * hauteur. Barres et reflet prennent la couleur d'accentuation, courbe et points celle du texte ; les barres
 * sont découpées le long de la courbe et autour des points (masque), pour qu'ils s'en détachent sur tous les
 * fonds.
 */
const HEIGHTS = [0.5, 0.8, 1, 0.7, 0.55];
const GAP = 2.4;
const WIDTH = (32 - GAP * 4) / HEIGHTS.length;
/** Hauteur de chaque point de la courbe, au-dessus du milieu de sa barre (elle passe tantôt dessus, tantôt dedans). */
const CURVE_Y = [13, 6, 14, 8, 19];
const round = (value: number): number => Math.round(value * 100) / 100;

/** Barres du logo, de gauche à droite. */
export const LOGO_BARS: readonly LogoBar[] = HEIGHTS.map((ratio, index) => {
  const height = Math.max(WIDTH, ratio * 26);
  return { x: round(8 + index * (WIDTH + GAP)), y: round(31 - height), width: round(WIDTH), height: round(height), radius: round(WIDTH / 2) };
});

/** Reflet des barres, dans le même ordre. */
export const LOGO_REFLECTIONS: readonly LogoBar[] = HEIGHTS.map((ratio, index) => ({
  x: round(8 + index * (WIDTH + GAP)),
  y: 33.5,
  width: round(WIDTH),
  height: round(Math.max(WIDTH, ratio * 9)),
  radius: round(WIDTH / 2),
}));

/** Opacité du reflet. */
export const LOGO_REFLECTION_OPACITY = 0.28;

/** Points de la courbe du temps total, un au-dessus du milieu de chaque barre. */
export const LOGO_POINTS: readonly LogoPoint[] = CURVE_Y.map((y, index) => ({ x: round(8 + index * (WIDTH + GAP) + WIDTH / 2), y }));

/** Épaisseur de la courbe et rayon des points. */
export const LOGO_CURVE_WIDTH = 2.2;
export const LOGO_POINT_RADIUS = 2.1;
/** Découpe des barres le long de la courbe et autour des points. */
export const LOGO_CUT_WIDTH = 4.4;
export const LOGO_CUT_RADIUS = 2.8;

/** Tracé lissé de la courbe (Catmull-Rom converti en courbes de Bézier), comme les courbes des graphiques. */
export const LOGO_CURVE = smooth(LOGO_POINTS);

function smooth(points: readonly LogoPoint[]): string {
  let path = `M${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index++) {
    const [p0, p1, p2, p3] = [points[Math.max(0, index - 1)], points[index], points[index + 1], points[Math.min(points.length - 1, index + 2)]];
    path +=
      ` C${round(p1.x + (p2.x - p0.x) / 6)} ${round(p1.y + (p2.y - p0.y) / 6)}` +
      ` ${round(p2.x - (p3.x - p1.x) / 6)} ${round(p2.y - (p3.y - p1.y) / 6)} ${p2.x} ${p2.y}`;
  }
  return path;
}

/*
 * Icône de l'onglet (22/12/2026) : les cinq barres seules, sans reflet ni courbe, agrandies à tout le carré pour
 * rester lisibles en 16 px. Grille de 3 unités sur 48 (1 px en 16 px) : barres de 6 de large espacées de 3, de
 * x = 3 à x = 45, pied à y = 45, hauteurs du logo ramenées à 42 au plus et arrondies à la grille.
 */
const ICON_UNIT = 3;

/** Barres de l'icône de l'onglet, de gauche à droite. */
export const ICON_BARS: readonly LogoBar[] = HEIGHTS.map((ratio, index) => {
  const height = Math.round((ratio * 42) / ICON_UNIT) * ICON_UNIT;
  return { x: ICON_UNIT + index * ICON_UNIT * 3, y: 45 - height, width: ICON_UNIT * 2, height, radius: ICON_UNIT };
});

/** L'icône de l'onglet en SVG autonome : les cinq barres dans `color`. */
export function iconSvg(color: string): string {
  const rects = ICON_BARS.map((bar) => `<rect x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="${bar.radius}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="${color}">${rects.join('')}</svg>`;
}
