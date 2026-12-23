import type { ChartMetric } from './chart-metric';

/** Mesure du graphique d'évolution : temps, visionnages, ou visionnages en barres avec la courbe du temps total. */
export type TrendMeasure = ChartMetric | 'mixed';
