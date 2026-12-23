import type { PeriodRange } from './period-range';

/** Filtres de la page Rapports ; `null` = pas de filtre. */
export interface ReportFilters {
  period: PeriodRange;
  libraryId: string | null;
  userId: string | null;
  mediaType: 'Movie' | 'Episode' | null;
}
