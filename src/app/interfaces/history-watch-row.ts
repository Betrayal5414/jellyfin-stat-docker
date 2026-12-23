import type { HistoryWatchDto, PlaybackSessionDto } from '@contracts';
import type { WatchedShare } from './watched-share';

/** Ligne de l'historique : un visionnage, avec ce qu'il faut pour l'afficher sans calcul dans le gabarit. */
export interface HistoryWatchRow {
  key: string;
  watch: HistoryWatchDto;
  /** Première lecture : média, utilisateur et affiche du visionnage. */
  first: PlaybackSessionDto;
  /** Lecture résumée pour les étiquettes : état de la dernière, drapeaux de toutes. */
  tagSource: PlaybackSessionDto;
  /** Appareil commun, « 2 appareils », ou « — ». */
  device: string;
  /** Application commune aux lectures, sinon `null`. */
  client: string | null;
  /**
   * Part regardée selon les statistiques (position la plus avancée, ou estimation par le temps joué
   * faute de position) ; à défaut de visionnage calculé, celle de ses lectures ; `null` si inconnue.
   */
  watched: WatchedShare | null;
  /** Visionnage terminé (règle des statistiques) : barre verte. */
  completed: boolean;
  /** Une lecture du visionnage est en cours : point vert sur la photo de l'utilisateur. */
  live: boolean;
  /** Fiche du film, ou de la série pour un épisode ; `null` sans fiche. */
  mediaRoute: string[] | null;
}
