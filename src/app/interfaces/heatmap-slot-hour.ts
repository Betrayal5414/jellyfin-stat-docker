/** Une heure dans le détail d'un créneau de la carte de chaleur (téléphone). */
export interface HeatmapSlotHour {
  hour: number;
  /** Texte complet pour les lecteurs d'écran : « De 21 h à 22 h : 3 visionnages, 2 h 40 au total ». */
  text: string;
  /** Durée affichée, « — » sans visionnage. */
  duration: string;
  /** Longueur de la barre (0 à 100), par rapport à l'heure la plus chargée du créneau. */
  share: number;
}
