/**
 * Couleurs des graphiques (Chart.js ne lit pas les variables CSS) : films dans l'accent, séries dans la
 * couleur suivante, groupes dans l'ordre de la palette du thème (ou en dégradé de l'accent).
 */
export interface ChartColors {
  Movie: string;
  Episode: string;
  /** Courbe du temps total (mesure « Mélangé ») : la couleur du texte. */
  line: string;
  /** Couleurs de `count` groupes, dans l'ordre ; au-delà de la palette, gris. */
  groups: (count: number) => readonly string[];
}
