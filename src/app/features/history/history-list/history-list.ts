import { DatePipe } from '@angular/common';
import { Component, LOCALE_ID, computed, inject, input, output } from '@angular/core';
import type { PlaybackSessionDto } from '@contracts';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tag } from '@openng/optimus-ui/tag';
import { itemImageUrl } from '../../../core/api/stats-query';
import type { HistoryDay } from '../../../interfaces/history-day';
import type { HistoryWatchRow } from '../../../interfaces/history-watch-row';
import { formatDay, sessionSubtitle, sessionTitle } from '../../../shared/pipes/format';
import { DurationPipe, PercentLabelPipe } from '../../../shared/pipes/format.pipes';
import { Poster } from '../../../shared/ui/poster/poster';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { SessionTags, sessionTags } from '../session-tags/session-tags';
import { COMPLETED_BAR, WATCHED_BAR } from '../watched-bar';

/**
 * Historique sur téléphone et tablette : un visionnage par ligne (affiche, titre, utilisateur, heure, durée et part
 * regardée), regroupés par jour quand la liste est triée par date. Toucher une ligne l'ouvre (`opened`),
 * ou la coche pendant une sélection (`toggled`) ; l'appareil et la méthode sont dans le détail.
 */
@Component({
  selector: 'app-history-list',
  imports: [PercentLabelPipe, DatePipe, ProgressBar, Skeleton, Tag, DurationPipe, Poster, SessionTags, UserAvatar],
  templateUrl: './history-list.html',
  styleUrl: './history-list.css',
})
export class HistoryList {
  private readonly locale = inject(LOCALE_ID);
  readonly rows = input.required<readonly HistoryWatchRow[]>();
  readonly loading = input(false);
  /** Liste triée par date : un titre par jour, l'heure dans chaque ligne (sinon la date). */
  readonly byDate = input(true);
  /** Sélection en cours : chaque ligne devient une case à cocher. */
  readonly selecting = input(false);
  readonly selection = input<readonly HistoryWatchRow[]>([]);
  readonly opened = output<HistoryWatchRow>();
  readonly toggled = output<HistoryWatchRow>();

  protected readonly selectedKeys = computed(() => new Set(this.selection().map((row) => row.key)));
  protected readonly days = computed<HistoryDay[]>(() => {
    const rows = this.rows();
    if (rows.length === 0) return [];
    if (!this.byDate()) return [{ key: 'all', label: null, rows: [...rows] }];
    const days: HistoryDay[] = [];
    for (const row of rows) {
      const label = formatDay(row.watch.watchedAt, this.locale);
      const day = days.at(-1);
      if (day?.label === label) day.rows.push(row);
      else days.push({ key: row.key, label, rows: [row] });
    }
    return days;
  });

  protected readonly barTokens = WATCHED_BAR;
  protected readonly completedBarTokens = COMPLETED_BAR;

  protected press(row: HistoryWatchRow): void {
    if (this.selecting()) this.toggled.emit(row);
    else this.opened.emit(row);
  }

  /** Étiquettes à montrer (en cours, courte, masquée, supprimé…) : pas de ligne vide sinon. */
  protected hasTags(row: HistoryWatchRow): boolean {
    return row.first.item.deleted || sessionTags(row.tagSource).length > 0;
  }

  protected title(session: PlaybackSessionDto): string {
    return sessionTitle(session);
  }

  protected subtitle(session: PlaybackSessionDto): string {
    return sessionSubtitle(session);
  }

  protected imageUrl(session: PlaybackSessionDto): string {
    return itemImageUrl(session.series?.id ?? session.item.id, null, 120);
  }
}
