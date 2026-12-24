import { DatePipe, JsonPipe, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, LOCALE_ID, computed, inject, input, model, signal } from '@angular/core';
import type { SyncJobName, SyncRunDto } from '@contracts';
import { Paginator, type PaginatorState } from '@openng/optimus-ui/paginator';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tag } from '@openng/optimus-ui/tag';
import type { RunDay } from '../../../interfaces/run-day';
import { formatDay } from '../../../shared/pipes/format';
import { RUN_STATUS, TRIGGER_LABELS, runDuration } from '../sync-runs';
import { runCountersLabel } from '../sync-jobs';

/**
 * Journal des exécutions sur téléphone et tablette : une ligne par exécution (résultat, tâche, heure, durée,
 * déclenchement), regroupées par jour. Toucher une ligne déplie son erreur ou ses compteurs.
 */
@Component({
  selector: 'app-run-list',
  imports: [DatePipe, JsonPipe, NgTemplateOutlet, Paginator, Skeleton, Tag],
  templateUrl: './run-list.html',
  styleUrl: './run-list.css',
  // Marge de défilement : la barre du haut, fixe, ne couvre pas le début de la liste au changement de page.
  host: { class: 'block scroll-mt-32' },
})
export class RunList {
  protected readonly runCountersLabel = runCountersLabel;

  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly runs = input.required<readonly SyncRunDto[]>();
  /** Nom affiché de chaque tâche. */
  readonly labels = input.required<ReadonlyMap<SyncJobName, string>>();
  readonly loading = input(false);
  readonly perPage = input.required<number>();
  readonly first = model(0);

  protected readonly opened = signal<ReadonlySet<number>>(new Set());
  protected readonly days = computed<RunDay[]>(() => {
    const days: RunDay[] = [];
    for (const run of this.runs().slice(this.first(), this.first() + this.perPage())) {
      const label = formatDay(run.startedAt, this.locale);
      const day = days.at(-1);
      if (day?.label === label) day.runs.push(run);
      else days.push({ key: run.id, label, runs: [run] });
    }
    return days;
  });

  protected readonly status = RUN_STATUS;
  protected readonly triggers = TRIGGER_LABELS;
  protected readonly duration = runDuration;

  /** Le contexte d'un gabarit n'est pas typé : retrouve le type d'une exécution. */
  protected asRun(run: unknown): SyncRunDto {
    return run as SyncRunDto;
  }

  protected toggle(id: number): void {
    this.opened.update((opened) => {
      const next = new Set(opened);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Page suivante : la liste se lit depuis son début. */
  protected changePage(state: PaginatorState): void {
    this.first.set(state.first ?? 0);
    this.host.nativeElement.scrollIntoView?.({ block: 'start' });
  }
}
