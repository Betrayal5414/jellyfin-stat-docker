import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SeasonEntryDto } from '@contracts';
import { ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { TableModule } from '@openng/optimus-ui/table';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { Tag } from '@openng/optimus-ui/tag';
import { stackedLayout } from '../../../core/responsive/media-query';
import { DurationPipe, RelativeTimePipe, TicksPipe } from '../../../shared/pipes/format.pipes';
import { EpisodeWatches } from '../episode-watches/episode-watches';
import { countLabel, pluralForm } from '../../../core/i18n/plural';

/** « 2 / 3 épisodes vus » d'une saison (épisodes supprimés comptés seulement s'ils ont été vus). */
export function seasonSummary(season: SeasonEntryDto): string {
  const present = season.episodes.filter((episode) => !episode.archived && !episode.isPlaceholder);
  const watched = present.filter((episode) => episode.watchCount > 0).length;
  const total = present.length;
  return pluralForm(total, { one: $localize`${watched}:watched: / ${total}:total: épisode vu`, other: $localize`${watched}:watched: / ${total}:total: épisodes vus` });
}

/**
 * Saisons d'une série en onglets (p-tabs), chacune avec ses épisodes (p-table) : numéro, titre,
 * durée, visionnages, temps et dernière lecture, tous utilisateurs confondus. Le titre mène à la
 * fiche de l'épisode ; une ligne vue se déplie sur ses visionnages. Sur téléphone et tablette, une liste
 * remplace le tableau, avec les mêmes gestes.
 */
@Component({
  selector: 'app-series-seasons',
  imports: [ButtonDirective, ButtonIcon, DurationPipe, EpisodeWatches, RelativeTimePipe, RouterLink, TicksPipe, TableModule, TabsModule, Tag],
  templateUrl: './series-seasons.html',
  styleUrl: './series-seasons.css',
})
export class SeriesSeasons {
  protected readonly text = { never: $localize`Jamais` };

  protected toggleLabel(open: boolean, episode: string): string {
    return open ? $localize`Masquer les visionnages de « ${episode}:episode: »` : $localize`Afficher les visionnages de « ${episode}:episode: »`;
  }

  protected watchesLabel(count: number): string {
    return countLabel(count, { one: $localize`visionnage`, other: $localize`visionnages` });
  }

  readonly seasons = input.required<readonly SeasonEntryDto[]>();
  /** Série affichée : adresse des fiches de ses épisodes. */
  readonly seriesId = input.required<string>();

  /** Téléphone et tablette : liste au lieu du tableau, et ses épisodes dépliés. */
  protected readonly stacked = stackedLayout();
  protected readonly opened = signal<ReadonlySet<string>>(new Set());

  /** Liste : elle occupe toute la largeur de la carte, sans la marge des onglets. */
  protected readonly listTabsTokens = { tabpanel: { padding: '0.875rem 0 0 0' } };

  /** Onglet ouvert au départ : la dernière saison regardée (la première si aucune). */
  protected readonly initialTab = computed(() => {
    const seasons = this.seasons();
    for (let index = seasons.length - 1; index >= 0; index -= 1) {
      if (seasons[index]!.episodes.some((episode) => episode.watchCount > 0)) return index;
    }
    return 0;
  });

  protected readonly tabs = computed(() =>
    this.seasons().map((season, index) => ({ index, name: season.name, summary: seasonSummary(season), episodes: [...season.episodes] })),
  );

  protected toggle(episodeId: string): void {
    this.opened.update((opened) => {
      const next = new Set(opened);
      if (!next.delete(episodeId)) next.add(episodeId);
      return next;
    });
  }
}
