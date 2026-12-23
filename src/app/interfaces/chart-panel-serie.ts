/** Série d'un graphique de téléphone (`phone-chart`). */
export interface ChartPanelSerie {
  label: string;
  /** Couleur de la pastille de la légende. */
  color: string;
  /** Valeurs exactes, une par période : millisecondes ou nombre de visionnages ; `null` sans période. */
  values: (number | null)[];
  /** Réglages Chart.js de la série (type, couleurs, remplissage). */
  dataset: Record<string, unknown>;
}
