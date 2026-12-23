/** Repère d'une pause sur la frise du détail d'une lecture, avec les lignes de son infobulle. */
export interface PauseMark {
  /** Position sur la frise, en % de la durée du média. */
  left: number;
  /** Heure de la pause, sans les secondes : « 12h52 ». */
  time: string;
  /** Moment dans le média : « Pause à 00:06:30 ». */
  position: string;
  /** Durée jusqu'à l'événement suivant : « Pendant 03 sec » ; `null` si la pause est le dernier événement. */
  duration: string | null;
}
