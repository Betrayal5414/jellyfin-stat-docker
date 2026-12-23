import type { HeatmapSlotHour } from './heatmap-slot-hour';

/** Case de la carte de chaleur sur téléphone : un jour et un moment de la journée (six heures). */
export interface HeatmapSlot {
  /** Repère unique : « 7-18 » pour dimanche, à partir de 18 h. */
  key: string;
  /** Titre du détail et nom de la case : « Les dimanches, soirée (18 h – 24 h) ». */
  title: string;
  /** Teinte de 0 à 4, par rapport au créneau le plus chargé. */
  level: number;
  /** « 14 visionnages, 15 h 20 au total » ou « aucun visionnage ». */
  text: string;
  hours: HeatmapSlotHour[];
}
