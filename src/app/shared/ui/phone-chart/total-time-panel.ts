import type { StatsCountDto } from '@contracts';
import { MIN_POINTS_FOR_CURVES, shapeDataset } from '../../../core/theme/chart-shapes';
import type { ChartPanel } from '../../../interfaces/chart-panel';

/** Temps total de chaque période, toutes séries confondues, en aire : second graphique du mode « Mélangé ». */
export function totalTimePanel(series: readonly { values: readonly StatsCountDto[] }[], color: string): ChartPanel {
  const points = Math.max(0, ...series.map((serie) => serie.values.length));
  const values = Array.from({ length: points }, (_, index) => series.reduce((sum, serie) => sum + (serie.values[index]?.totalPlayMs ?? 0), 0));
  // Peu de points : ils sont dessinés (un point seul serait invisible). Courbe « monotone » : entre deux
  // valeurs, elle ne descend pas sous zéro.
  const pointRadius = points < MIN_POINTS_FOR_CURVES ? 3 : 0;
  return {
    title: $localize`Temps total`,
    time: true,
    stacked: false,
    bars: false,
    showTotal: true,
    series: [{ label: $localize`Temps total`, color, values, dataset: { ...shapeDataset('overlap', color, 0), cubicInterpolationMode: 'monotone', pointRadius } }],
  };
}
