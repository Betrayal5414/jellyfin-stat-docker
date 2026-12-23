import type { LiveSessionDto } from '@contracts';

/** Ligne d'une lecture en cours (tableau ou liste) : la lecture et ce qui s'en affiche, déjà mis en forme. */
export interface LiveSessionRow {
  session: LiveSessionDto;
  title: string;
  subtitle: string;
  /** Fiche du média (film, ou série d'un épisode) ; `null` sans fiche. */
  mediaRoute: string[] | null;
  posterSrc: string | null;
  posterBlurhash: string | null;
  device: string;
  isPaused: boolean;
  percent: number | null;
  position: string;
  method: string;
  isTranscoding: boolean;
}
