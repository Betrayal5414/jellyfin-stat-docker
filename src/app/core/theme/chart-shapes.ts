import type { ChartShape } from '../../interfaces/chart-shape';

/** Clé de stockage de la forme des graphiques (choix propre à ce navigateur). */
export const CHART_SHAPE_STORAGE_KEY = 'jfs-chart-shape';
export const DEFAULT_CHART_SHAPE: ChartShape = 'bar';

/** Les formes proposées dans Paramètres → Apparence. */
export const CHART_SHAPES: readonly { id: ChartShape; name: string; hint: string }[] = [
  { id: 'bar', name: $localize`Barres`, hint: $localize`Empilées` },
  { id: 'stacked', name: $localize`Aires empilées`, hint: $localize`Lissées, le haut donne le total` },
  { id: 'overlap', name: $localize`Aires superposées`, hint: $localize`Peut masquer les petites` },
  { id: 'line', name: $localize`Courbes`, hint: $localize`Sans remplissage` },
];

/** En dessous de ce nombre de points, une courbe lissée inventerait des formes : les barres restent. */
export const MIN_POINTS_FOR_CURVES = 5;

/**
 * Forme réellement dessinée : les barres restent pour la mesure « Mélangé » (la courbe du temps total
 * passerait par-dessus des aires) et pour moins de 5 points.
 */
export function effectiveShape(shape: ChartShape, mixed: boolean, points: number): ChartShape {
  return mixed || points < MIN_POINTS_FOR_CURVES ? 'bar' : shape;
}

/** Vrai si les séries s'empilent (barres et aires empilées) : l'axe vertical cumule les valeurs. */
export const isStackedShape = (shape: ChartShape) => shape === 'bar' || shape === 'stacked';

/** Couleur hexadécimale (#rrggbb) avec une opacité. */
const withAlpha = (hex: string, alpha: number) => `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;

interface GradientContext {
  chart: { chartArea?: { top: number; bottom: number }; ctx: CanvasRenderingContext2D };
}

/** Dégradé vertical de remplissage : plus dense en haut, presque transparent en bas. */
function gradient(color: string, top: number, bottom: number) {
  return (context: GradientContext): string | CanvasGradient => {
    const area = context.chart.chartArea;
    if (!area) return withAlpha(color, top);
    const fill = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    fill.addColorStop(0, withAlpha(color, top));
    fill.addColorStop(1, withAlpha(color, bottom));
    return fill;
  };
}

const CURVE = { type: 'line', tension: 0.4, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 8 };

/**
 * Propriétés Chart.js d'une série selon la forme. `index` : rang de la série (une aire empilée se remplit
 * jusqu'à la précédente, la première jusqu'à zéro).
 */
export function shapeDataset(shape: ChartShape, color: string, index: number): Record<string, unknown> {
  switch (shape) {
    case 'bar':
      // Écart de 2 px entre les segments empilés : bordure transparente, le fond de la carte apparaît.
      return { type: 'bar', backgroundColor: color, borderColor: 'rgba(0, 0, 0, 0)', borderWidth: { top: 2, bottom: 0, left: 0, right: 0 }, borderRadius: 4, borderSkipped: 'bottom', maxBarThickness: 40 };
    case 'stacked':
      return { ...CURVE, borderColor: color, backgroundColor: gradient(color, 0.7, 0.25), fill: index === 0 ? 'origin' : '-1' };
    case 'overlap':
      return { ...CURVE, borderColor: color, backgroundColor: gradient(color, 0.55, 0.04), fill: 'origin' };
    case 'line':
      return { ...CURVE, borderColor: color, backgroundColor: color, fill: false };
  }
}
