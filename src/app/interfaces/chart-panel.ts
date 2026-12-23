import type { ChartPanelSerie } from './chart-panel-serie';

/** Un des graphiques empilés sur téléphone (`phone-chart`) : une seule mesure, un seul axe. */
export interface ChartPanel {
  title: string;
  /** Vrai : valeurs en millisecondes, dessinées en heures ; faux : nombre de visionnages. */
  time: boolean;
  /** Vrai si les séries s'empilent. */
  stacked: boolean;
  /** Vrai si les séries sont des barres. */
  bars: boolean;
  /** Vrai pour écrire la somme des séries à côté du titre (sans objet pour une comparaison). */
  showTotal: boolean;
  series: ChartPanelSerie[];
}
