import type { PlaybackSessionDto } from '@contracts';

/** Ligne de « Dernières lectures » : un visionnage, résumé pour l'affichage. */
export interface RecentWatch {
  key: string;
  /** Première lecture : média, utilisateur, affiche et date. */
  first: PlaybackSessionDto;
  /** Date du visionnage (réglage « Date d'un visionnage » : fin ou début). */
  watchedAt: string;
  /** Durée cumulée des lectures du visionnage. */
  playDurationMs: number;
  /** Nombre de lectures (reprises comprises). */
  sessionCount: number;
  /** Application commune aux lectures, sinon `null`. */
  client: string | null;
  /** État de la dernière lecture. */
  state: PlaybackSessionDto['state'];
  /** Lectures du visionnage (actions : masquer, supprimer). */
  sessions: PlaybackSessionDto[];
}
