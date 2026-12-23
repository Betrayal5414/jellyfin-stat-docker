import type { PlaybackEventDto } from '@contracts';

/**
 * Ligne du tableau des événements bruts (détail d'une lecture) : un événement ; plusieurs
 * progressions consécutives réunies sur une ligne dépliable ; ou un saut dans le média (avance
 * rapide, retour en arrière) avec les micro-pauses de l'application qui l'accompagnent, dépliable.
 */
export type EventRow =
  | { key: string; kind: 'event'; event: PlaybackEventDto }
  | { key: string; kind: 'progress'; events: PlaybackEventDto[] }
  | {
      key: string;
      kind: 'seek';
      events: PlaybackEventDto[];
      direction: 'forward' | 'back';
      /** Positions avant et après le saut, en ticks. */
      fromTicks: number;
      toTicks: number;
      /** Partie sautée (avance) ou revue (retour), en millisecondes. */
      amountMs: number;
    };
