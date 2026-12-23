/**
 * Période des statistiques : dates locales `AAAA-MM-JJ` (bornes incluses ; `null` = sans limite), ou
 * instant `since` pour les 24 heures glissantes.
 */
export interface PeriodRange {
  from: string | null;
  to: string | null;
  since?: string | null;
}
