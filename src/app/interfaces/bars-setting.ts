import type { StatsGranularity } from '@contracts';

/** Réglage « Barres » de Rapports : découpage automatique, ou une barre par heure, jour, semaine, mois ou année. */
export type BarsSetting = 'auto' | StatsGranularity;
