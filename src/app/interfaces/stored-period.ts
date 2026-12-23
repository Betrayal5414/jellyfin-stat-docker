import type { PeriodPreset } from './period-preset';

/** Choix de période mémorisé dans le navigateur (raccourci, et dates pour une période personnalisée). */
export interface StoredPeriod {
  preset: PeriodPreset;
  dates?: [string, string];
}
