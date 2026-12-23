import { DatePipe, JsonPipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { SyncJobDto, SyncJobName, SyncRunDto, SyncRunListResponse, SyncStatusResponse, UpdateSyncJobRequest } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Button, ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Dialog } from '@openng/optimus-ui/dialog';
import { Message } from '@openng/optimus-ui/message';
import { Select } from '@openng/optimus-ui/select';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { TableModule } from '@openng/optimus-ui/table';
import { Tag } from '@openng/optimus-ui/tag';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { apiErrorCode, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import { phoneLayout, stackedLayout } from '../../../core/responsive/media-query';
import type { SyncActivity } from '../../../interfaces/sync-activity';
import { JobList } from '../job-list/job-list';
import { RunList } from '../run-list/run-list';
import { SettingsApi } from '../settings-api';
import { JOB_DESCRIPTIONS, everyLabel, hourOptions, intervalOptions, jobStateIcon, jobStateLabel } from '../sync-jobs';
import { RUN_STATUS, TRIGGER_LABELS, runDuration } from '../sync-runs';

/** Exécutions chargées pour le journal (maximum de `GET /sync/runs`) et lignes par page. */
export const RUN_LIMIT = 100;
export const RUNS_PER_PAGE = 10;

/** Notification de fin d'une tâche lancée à la main, selon l'issue de son exécution. */
export const FINISHED_TOASTS: Record<Exclude<SyncRunDto['status'], 'running'>, { severity: 'success' | 'error' | 'warn'; detail: string }> = {
  success: { severity: 'success', detail: 'Tâche terminée.' },
  failed: { severity: 'error', detail: 'La tâche a échoué. Détail dans le journal.' },
  interrupted: { severity: 'warn', detail: 'La tâche a été interrompue.' },
};

/** Réglage enregistré, en clair. */
function changeMessage({ enabled, intervalMinutes, dailyHour }: UpdateSyncJobRequest): string {
  if (enabled !== undefined) return enabled ? 'Tâche réactivée.' : 'Tâche suspendue : elle ne s’exécutera plus d’elle-même.';
  if (intervalMinutes !== undefined) return `Rythme enregistré : ${everyLabel(intervalMinutes).toLowerCase()}.`;
  return `Heure enregistrée : chaque jour à ${dailyHour} h.`;
}

/**
 * Onglet « Synchronisation » : tâches planifiées (état, rôle, rythme, activation, lancement immédiat) ; leur
 * dernière ligne ouvre le journal des 100 dernières exécutions dans une boîte de dialogue. Deux listes
 * remplacent la grille et le tableau sur téléphone et tablette (`job-list`, `run-list`).
 * Chaque réglage est enregistré dès qu'il change. Tant qu'une tâche tourne ou attend, l'état est relu
 * toutes les 3 s (onglet visible seulement).
 */
@Component({
  selector: 'app-sync-settings',
  imports: [DatePipe, JsonPipe, FormsModule, Button, ButtonDirective, ButtonIcon, Card, Dialog, Message, Select, Skeleton, TableModule, Tag, ToggleSwitch, Tooltip, JobList, RunList],
  templateUrl: './sync-settings.html',
  styleUrl: './sync-settings.css',
})
export class SyncSettings {
  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);

  protected readonly status = httpResource<SyncStatusResponse>(() => apiUrl('sync/status'));
  protected readonly runFilter = signal<SyncJobName | null>(null);
  /** Boîte du journal ouverte : le journal n'est chargé qu'à ce moment. */
  protected readonly journalOpen = signal(false);
  protected readonly runs = httpResource<SyncRunListResponse>(() =>
    this.journalOpen()
      ? {
          url: apiUrl('sync/runs'),
          // Le maximum de l'API ; le tableau les présente page par page (pagination côté interface).
          params: { limit: RUN_LIMIT, ...(this.runFilter() ? { job: this.runFilter()! } : {}) },
        }
      : undefined,
  );

  /** Téléphone : champs et boutons sur toute la largeur. */
  protected readonly phone = phoneLayout();
  /** Téléphone et tablette : des listes remplacent les tableaux. */
  protected readonly stacked = stackedLayout();
  protected readonly jobs = computed(() => this.status.value()?.jobs ?? []);
  /** Même largeur pour tous les sélecteurs de rythme : les contrôles des tâches restent alignés. */
  protected readonly selectPt = { root: { class: 'w-48' } };

  /** Nombre de tâches actives, en étiquette dans l'en-tête des tâches planifiées. */
  protected readonly activeCount = computed(() => {
    const jobs = this.jobs();
    const active = jobs.filter((job) => job.enabled).length;
    return `${active} active${active > 1 ? 's' : ''} sur ${jobs.length}`;
  });
  /**
   * Alerte en tête de l'onglet, seulement quand il se passe quelque chose : une tâche en cours
   * (et celles en attente), sinon des tâches en attente, sinon les tâches dont la dernière
   * exécution a échoué ou a été interrompue. Rien quand tout va bien.
   */
  protected readonly activity = computed<SyncActivity | null>(() => {
    const jobs = this.jobs();
    const running = jobs.find((job) => job.running);
    const queued = jobs.filter((job) => job.queued).length;
    const waiting = queued > 0 ? ` · ${queued} tâche${queued > 1 ? 's' : ''} en attente` : '';
    if (running) return { severity: 'info', icon: 'ti ti-loader-2 animate-spin motion-reduce:animate-none', text: `« ${running.label} » en cours${waiting}` };
    if (queued > 0) return { severity: 'info', icon: 'ti ti-clock', text: `${queued} tâche${queued > 1 ? 's' : ''} en attente` };
    const failed = jobs.filter((job) => job.lastStatus === 'failed');
    if (failed.length > 0) {
      return { severity: 'error', icon: 'ti ti-alert-triangle', text: `Dernière exécution en échec : ${failed.map((job) => job.label).join(', ')}. Détail dans le journal.` };
    }
    const interrupted = jobs.filter((job) => job.lastStatus === 'interrupted');
    if (interrupted.length > 0) {
      return { severity: 'warn', icon: 'ti ti-alert-circle', text: `Dernière exécution interrompue : ${interrupted.map((job) => job.label).join(', ')}.` };
    }
    return null;
  });
  protected readonly runItems = computed(() => this.runs.value()?.items ?? []);
  protected readonly labels = computed<ReadonlyMap<SyncJobName, string>>(() => new Map(this.jobs().map((job) => [job.name, job.label])));
  protected readonly jobFilterOptions = computed(() => this.jobs().map((job) => ({ label: job.label, value: job.name })));
  protected readonly busy = computed(() => this.jobs().some((job) => job.running || job.queued) || this.runItems().some((run) => run.status === 'running'));
  /** Tâche en cours d'enregistrement ou de lancement (bouton en attente). */
  protected readonly pending = signal<SyncJobName | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly descriptions = JOB_DESCRIPTIONS;
  protected readonly runStatus = RUN_STATUS;
  protected readonly stateIcon = jobStateIcon;
  protected readonly stateLabel = jobStateLabel;
  protected readonly hourOptions = hourOptions;
  protected readonly intervalOptions = intervalOptions;
  protected readonly runDuration = runDuration;
  protected readonly runsPerPage = RUNS_PER_PAGE;
  /** Première ligne affichée du journal ; revient à 0 quand le filtre par tâche change. */
  protected readonly runFirst = linkedSignal({ source: () => this.runFilter(), computation: () => 0 });

  /**
   * Tâches lancées depuis cet onglet et pas encore terminées : date de leur dernière exécution au
   * lancement, et si on les a vues en cours. Une tâche est terminée quand elle n'est plus ni en cours
   * ni en attente, après l'avoir été ou avec une nouvelle exécution (tâche brève, finie avant la relecture).
   */
  private readonly launched = new Map<SyncJobName, { lastRunAt: string | null; seenActive: boolean }>();

  constructor() {
    effect(() => {
      for (const job of this.jobs()) {
        const watch = this.launched.get(job.name);
        if (!watch) continue;
        if (job.running || job.queued) {
          watch.seenActive = true;
          continue;
        }
        if (!job.lastStatus || (!watch.seenActive && job.lastRunAt === watch.lastRunAt)) continue;
        this.launched.delete(job.name);
        const toast = FINISHED_TOASTS[job.lastStatus];
        this.messages.add({ severity: toast.severity, summary: job.label, detail: toast.detail, life: 5000 });
      }
    });
    pollWhileVisible(() => {
      if (this.busy()) this.refresh();
    }, 3000);
  }

  // Les lignes de p-table ne sont pas typées : libellés par méthode.
  protected triggerLabel(run: SyncRunDto): string {
    return TRIGGER_LABELS[run.trigger];
  }

  protected runStatusOf(run: SyncRunDto): (typeof RUN_STATUS)[SyncRunDto['status']] {
    return RUN_STATUS[run.status];
  }

  protected labelOf(name: SyncJobName): string {
    return this.labels().get(name) ?? name;
  }

  protected refresh(): void {
    this.status.reload();
    this.runs.reload();
  }

  protected async update(job: SyncJobDto, patch: UpdateSyncJobRequest): Promise<void> {
    this.error.set(null);
    this.pending.set(job.name);
    try {
      await this.api.updateJob(job.name, patch);
      this.messages.add({ severity: 'success', summary: job.label, detail: changeMessage(patch), life: 3000 });
    } catch (error) {
      this.error.set(`${job.label} : ${apiErrorMessage(error)}`);
    } finally {
      this.pending.set(null);
      this.status.reload();
    }
  }

  protected async run(job: SyncJobDto): Promise<void> {
    this.error.set(null);
    this.pending.set(job.name);
    try {
      await this.api.runJob(job.name);
      this.launched.set(job.name, { lastRunAt: job.lastRunAt, seenActive: false });
      this.messages.add({ severity: 'info', summary: job.label, detail: 'Tâche lancée.', life: 3000 });
    } catch (error) {
      this.error.set(apiErrorCode(error) === 'CONFLICT' ? `${job.label} : déjà en cours ou en attente.` : `${job.label} : ${apiErrorMessage(error)}`);
    } finally {
      this.pending.set(null);
      this.refresh();
    }
  }
}
