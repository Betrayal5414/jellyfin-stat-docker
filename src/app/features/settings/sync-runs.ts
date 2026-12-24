import { formatDate } from '@angular/common';
import type { SyncRunDto } from '@contracts';
import { DAY_TIME_FORMAT, formatDuration } from '../../shared/pipes/format';
import { STATE_ICONS } from './state-icons';

type Severity = 'success' | 'info' | 'warn' | 'secondary' | 'danger';

/** Issue d'une exécution : étiquette, et icône de la liste du téléphone. */
export const RUN_STATUS: Record<SyncRunDto['status'], { label: string; severity: Severity; icon: string }> = {
  running: { label: $localize`En cours`, severity: 'info', icon: STATE_ICONS.waiting },
  success: { label: $localize`Réussie`, severity: 'success', icon: STATE_ICONS.ok },
  failed: { label: $localize`Échec`, severity: 'danger', icon: STATE_ICONS.error },
  interrupted: { label: $localize`Interrompue`, severity: 'warn', icon: STATE_ICONS.warn },
};

export const TRIGGER_LABELS: Record<SyncRunDto['trigger'], string> = {
  schedule: $localize`Planifiée`,
  manual: $localize`Manuelle`,
  startup: $localize`Au démarrage`,
};

/** Durée d'une exécution (« 1 min 20 s », secondes comprises sous l'heure) ; « — » si elle n'est pas terminée. */
export function runDuration(run: Pick<SyncRunDto, 'startedAt' | 'finishedAt'>): string {
  if (!run.finishedAt) return '—';
  const ms = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
  if (ms < 1000) return $localize`moins d’1 s`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 3600) return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  return formatDuration(ms);
}

/** Moment d'une exécution, au plus court : « 14:23 » le jour même, « 18/12 à 04:00 » sinon. */
export function runMoment(date: string, locale: string): string {
  const today = new Date(date).toDateString() === new Date().toDateString();
  return formatDate(date, today ? 'HH:mm' : DAY_TIME_FORMAT, locale);
}
