import { Component, LOCALE_ID, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { SyncJobDto, SyncJobName } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Select } from '@openng/optimus-ui/select';
import { Tag } from '@openng/optimus-ui/tag';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';
import type { JobChange } from '../../../interfaces/job-change';
import { JOB_DESCRIPTIONS, JOB_LABELS, hourOptions, intervalOptions, jobStateIcon } from '../sync-jobs';
import { RUN_STATUS, runMoment } from '../sync-runs';
import { jobRhythmLabel, jobTimeLabel, runCountersLabel, runDetailLabel, runNowLabel } from '../sync-jobs';

/**
 * Tâches planifiées sur téléphone et tablette : une ligne par tâche (état, nom, prochaine exécution, bouton de
 * lancement). Toucher une ligne déplie son rôle, sa dernière exécution et ses réglages, une à la fois.
 */
@Component({
  selector: 'app-job-list',
  imports: [FormsModule, Button, Select, Tag, ToggleSwitch],
  templateUrl: './job-list.html',
  styleUrl: './job-list.css',
})
export class JobList {
  protected readonly runNowLabel = runNowLabel;
  protected readonly jobTimeLabel = jobTimeLabel;
  protected readonly jobRhythmLabel = jobRhythmLabel;
  protected readonly runCountersLabel = runCountersLabel;
  protected readonly runDetailLabel = runDetailLabel;

  private readonly locale = inject(LOCALE_ID);

  readonly jobs = input.required<readonly SyncJobDto[]>();
  /** Tâche en cours d'enregistrement ou de lancement. */
  readonly pending = input<SyncJobName | null>(null);
  readonly launched = output<SyncJobDto>();
  readonly changed = output<JobChange>();

  protected readonly opened = signal<SyncJobName | null>(null);
  protected readonly descriptions = JOB_DESCRIPTIONS;
  protected readonly jobLabels = JOB_LABELS;
  protected readonly status = RUN_STATUS;
  protected readonly hourOptions = hourOptions;
  protected readonly intervalOptions = intervalOptions;

  protected toggle(name: SyncJobName): void {
    this.opened.update((opened) => (opened === name ? null : name));
  }

  protected moment(date: string): string {
    return runMoment(date, this.locale);
  }

  /** Icône d'état : ce que fait la tâche, sinon l'issue de sa dernière exécution. */
  protected readonly icon = jobStateIcon;

  /** Deuxième ligne : « En cours », « En attente », « Suspendue » ou la prochaine exécution. */
  protected summary(job: SyncJobDto): string {
    if (job.running) return $localize`En cours`;
    if (job.queued) return $localize`En attente`;
    if (!job.enabled) return $localize`Suspendue`;
    return $localize`Prochaine : ${job.nextRunAt ? this.moment(job.nextRunAt) : '—'}:moment:`;
  }
}
