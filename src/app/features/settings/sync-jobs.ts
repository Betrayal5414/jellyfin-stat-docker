import type { SyncJobDto, SyncJobName } from '@contracts';
import { STATE_ICONS } from './state-icons';
import { RUN_STATUS } from './sync-runs';

/** Rôle de chaque tâche, en clair. */
export const JOB_DESCRIPTIONS: Record<SyncJobName, string> = {
  catalog_full: 'Relit tout le catalogue de Jellyfin : utilisateurs, bibliothèques, films et séries ; repère les éléments supprimés.',
  catalog_recent: 'Ajoute les nouveautés et applique les modifications depuis la dernière synchronisation.',
  activity_reconcile: 'Récupère dans le journal d’activité de Jellyfin les lectures manquées (backend arrêté, coupure).',
  stats_rebuild: 'Recalcule toutes les statistiques. Elle s’exécute aussi après chaque changement de seuil ou d’exclusion.',
  backup: 'Sauvegarde la base (SQL et JSONL). Fréquence, conservation et téléchargement : onglet Données.',
};

/** Intervalles proposés (minutes) ; seuls ceux compris dans les bornes de la tâche sont offerts. */
const INTERVAL_PRESETS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080];

/** « 15 min », « 2 h », « 1 jour », « 7 jours ». */
export function formatInterval(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? '1 jour' : `${minutes / 1440} jours`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  if (minutes > 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${minutes} min`;
}

/** « Toutes les 15 min », « Toutes les heures », « Tous les jours », « Tous les 7 jours ». */
export function everyLabel(minutes: number): string {
  if (minutes === 60) return 'Toutes les heures';
  if (minutes === 1440) return 'Tous les jours';
  if (minutes % 1440 === 0) return `Tous les ${minutes / 1440} jours`;
  return `Toutes les ${formatInterval(minutes)}`;
}

/** Choix d'intervalle d'une tâche : préréglages dans ses bornes, plus la valeur actuelle si elle n'y figure pas. */
export function intervalOptions(job: Pick<SyncJobDto, 'intervalMinutes' | 'intervalBounds'>): { label: string; value: number }[] {
  const values = new Set(INTERVAL_PRESETS.filter((value) => value >= job.intervalBounds.min && value <= job.intervalBounds.max));
  values.add(job.intervalMinutes);
  return [...values].sort((a, b) => a - b).map((value) => ({ label: everyLabel(value), value }));
}

type JobState = Pick<SyncJobDto, 'running' | 'queued' | 'enabled' | 'lastStatus'>;

/** Icône d'état d'une tâche, couleur comprise : ce qu'elle fait, sinon l'issue de sa dernière exécution. */
export function jobStateIcon(job: JobState): string {
  if (job.running) return RUN_STATUS.running.icon;
  if (job.queued) return 'ti ti-clock text-muted-color';
  if (!job.enabled) return 'ti ti-player-pause text-orange-700 dark:text-orange-400';
  return job.lastStatus ? RUN_STATUS[job.lastStatus].icon : STATE_ICONS.unknown;
}

/** Ce que dit l'icône d'état, pour les lecteurs d'écran. */
export function jobStateLabel(job: JobState): string {
  if (job.running) return 'En cours';
  if (job.queued) return 'En attente';
  if (!job.enabled) return 'Suspendue';
  return job.lastStatus ? `Dernière exécution : ${RUN_STATUS[job.lastStatus].label.toLowerCase()}` : 'Jamais exécutée';
}

/** Heures d'une tâche à heure fixe ; la sauvegarde n'est pas forcément quotidienne (fréquence réglable). */
export function hourOptions(job: Pick<SyncJobDto, 'name'>): { label: string; value: number }[] {
  return Array.from({ length: 24 }, (_, hour) => ({ label: job.name === 'backup' ? `À ${hour} h` : `Chaque jour à ${hour} h`, value: hour }));
}
