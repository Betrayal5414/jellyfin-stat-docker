import type { EventLine } from './event-line';

/** Étapes d'un même jour dans la frise des événements bruts sur téléphone et tablette. */
export interface EventDay {
  key: string;
  /** « Mercredi 16 décembre ». */
  label: string;
  lines: EventLine[];
}
