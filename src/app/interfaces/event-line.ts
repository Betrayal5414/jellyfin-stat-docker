import type { PlaybackEventDto } from '@contracts';

/** Étape de la frise des événements bruts sur téléphone et tablette, prête à afficher. */
export interface EventLine {
  key: string;
  /** « Pause », « 4 progressions », « Avance rapide »… */
  label: string;
  /** Icône de l'étape et couleurs de son rond (classes). */
  icon: string;
  tone: string;
  /** Durée d'une pause, partie sautée ou revue. */
  badge: { value: string; severity: 'warn' | 'info' | undefined } | null;
  /** « 4:45 », ou « 3:03 à 4:33 » ; `null` si la position est inconnue. */
  position: string | null;
  /** Événement de l'étape, ou le premier de ceux qu'elle réunit. */
  event: PlaybackEventDto;
  /** Événements réunis (progressions, saut) ; vide pour un événement seul. */
  children: PlaybackEventDto[];
  expandable: boolean;
}
