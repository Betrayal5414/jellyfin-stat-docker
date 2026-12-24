import { countLabel } from '../../../core/i18n/plural';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SeriesProgressDto } from '@contracts';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { TableModule } from '@openng/optimus-ui/table';
import { stackedLayout } from '../../../core/responsive/media-query';
import { episodeCode, episodeLabel, formatDuration, formatRelativeTime } from '../../../shared/pipes/format';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';

/**
 * Progression de chaque utilisateur dans une série (p-table) : épisodes vus sur le total, terminés,
 * temps, dernier épisode commencé. La barre est décorative : la valeur est écrite à côté. Sur téléphone et
 * tablette, une liste remplace le tableau : toucher une ligne ouvre la fiche de l'utilisateur.
 */
@Component({
  selector: 'app-series-progress',
  imports: [ProgressBar, RouterLink, TableModule, UserAvatar],
  templateUrl: './series-progress.html',
  styleUrl: './series-progress.css',
})
export class SeriesProgress {
  readonly progress = input.required<readonly SeriesProgressDto[]>();
  /** Épisodes présents dans Jellyfin (total de référence). */
  readonly episodeCount = input.required<number>();

  /** Téléphone et tablette : liste au lieu du tableau. */
  protected readonly stacked = stackedLayout();
  protected readonly listBarTokens = { root: { height: '0.375rem' } };
  protected readonly barTokens = { root: { height: '0.5rem' } };

  protected readonly rows = computed(() =>
    this.progress().map((entry) => {
      const total = this.episodeCount();
      const last = entry.lastEpisode;
      return {
        user: entry.user,
        watched: `${entry.watchedEpisodes} / ${total}`,
        percent: total > 0 ? Math.min(100, Math.round((entry.watchedEpisodes / total) * 100)) : 0,
        completed: entry.completedEpisodes,
        completedLabel: countLabel(entry.completedEpisodes, { one: $localize`terminé`, other: $localize`terminés` }),
        time: formatDuration(entry.totalPlayMs),
        lastEpisode: last ? [episodeCode(last.parentIndexNumber, last.indexNumber), last.name].filter(Boolean).join(' · ') : '—',
        lastWatched: formatRelativeTime(entry.lastWatchedAt),
        lastLabel: [last ? episodeLabel(last.parentIndexNumber, last.indexNumber) || last.name : null, formatRelativeTime(entry.lastWatchedAt)].filter(Boolean).join(' · '),
      };
    }),
  );
}
