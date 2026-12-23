import { httpResource } from '@angular/common/http';
import { Component, input } from '@angular/core';
import type { HistoryWatchListResponse } from '@contracts';
import { apiUrl } from '../../../core/api/api';
import { reloadOnSessionChanges } from '../../../core/history/session-actions';
import { RecentActivity } from '../../../shared/ui/recent-activity/recent-activity';

/** Visionnages affichés pour un épisode déplié (les plus récents). */
export const EPISODE_WATCH_LIMIT = 20;

/**
 * Visionnages d'un épisode, chargés à l'ouverture de sa ligne dans le tableau des saisons : tous les
 * utilisateurs, depuis toujours, sans les lectures courtes ; reprises regroupées, comme dans
 * « Dernières lectures ».
 */
@Component({
  selector: 'app-episode-watches',
  imports: [RecentActivity],
  templateUrl: './episode-watches.html',
  styleUrl: './episode-watches.css',
})
export class EpisodeWatches {
  readonly episodeId = input.required<string>();

  protected readonly watches = httpResource<HistoryWatchListResponse>(() => ({
    url: apiUrl('history/watches'),
    params: { itemId: this.episodeId(), includeShort: 'false', limit: EPISODE_WATCH_LIMIT },
  }));

  constructor() {
    // Lecture masquée ou supprimée depuis le menu ⋮ : liste rechargée.
    reloadOnSessionChanges(() => [this.watches]);
  }
}
