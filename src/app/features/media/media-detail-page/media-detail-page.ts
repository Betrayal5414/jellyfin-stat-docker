import { DatePipe } from '@angular/common';
import { HttpContext, httpResource } from '@angular/common/http';
import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type {
  HistoryWatchListResponse,
  ItemDetailResponse,
  ItemStatsResponse,
  SeriesEpisodesResponse,
  StatsOverviewResponse,
  StatsWindowKey,
  TimeseriesResponse,
  TopUsersResponse,
} from '@contracts';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { SILENT_ERRORS, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { chartGranularity, periodParams } from '../../../core/api/stats-query';
import type { PeriodRange } from '../../../interfaces/period-range';
import { formatBytes, formatDuration, formatRelativeTime } from '../../../shared/pipes/format';
import { ActivityChart } from '../../../shared/ui/activity-chart/activity-chart';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { PeriodPicker, initialPeriod, toLocalDate } from '../../../shared/ui/period-picker/period-picker';
import { RankedUsers } from '../../../shared/ui/ranked-users/ranked-users';
import { RecentActivity } from '../../../shared/ui/recent-activity/recent-activity';
import type { KeyFigure } from '../../../interfaces/key-figure';
import { Divider } from '@openng/optimus-ui/divider';
import { KeyFigures } from '../../../shared/ui/key-figures/key-figures';
import { MediaFile } from '../media-file/media-file';
import { MediaHero } from '../media-hero/media-hero';
import { MediaMerge } from '../media-merge/media-merge';
import { SeriesProgress } from '../series-progress/series-progress';
import { SeriesSeasons } from '../series-seasons/series-seasons';
import { reloadOnSessionChanges } from '../../../core/history/session-actions';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';

/** Période choisie sur les fiches des films et des séries (commune à toutes les fiches). */
export const MEDIA_PERIOD_KEY = 'jfs-media-period';

const WINDOW_LABELS: Record<StatsWindowKey, string> = { today: $localize`Aujourd’hui`, last7Days: $localize`7 derniers jours`, last30Days: $localize`30 derniers jours`, all: $localize`Depuis toujours` };
const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/**
 * Fiche d'un film (`/films/:id`) ou d'une série (`/series/:id`) : en-tête avec fond et affiche,
 * chiffres de toujours et de la période, activité, spectateurs, dernières lectures ; pour un film,
 * ses informations et son fichier ; pour une série, son contenu, ses saisons et épisodes, et la
 * progression de chaque utilisateur. Un identifiant inconnu affiche un message (sans notification)
 * et aucune autre requête n'est lancée.
 */
@Component({
  selector: 'app-media-detail-page',
  imports: [
    DatePipe, RouterLink, ButtonDirective, ButtonIcon, ButtonLabel, Card, Skeleton,
    ActivityChart, EmptyState, MediaFile, MediaHero, MediaMerge, PeriodPicker, RankedUsers, RecentActivity, SeriesProgress, SeriesSeasons, KeyFigures, Divider,
  ],
  templateUrl: './media-detail-page.html',
  styleUrl: './media-detail-page.css',
})
export class MediaDetailPage {
  protected readonly text = {
    episodesWatched: $localize`Épisodes vus`,
    watches: $localize`Visionnages`,
    content: $localize`Contenu`,
    information: $localize`Informations`,
  };

  /** Identifiant Jellyfin du média (paramètre de l'adresse). */
  readonly id = input.required<string>();

  protected readonly periodKey = MEDIA_PERIOD_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(MEDIA_PERIOD_KEY));

  protected readonly detail = httpResource<ItemDetailResponse>(() => ({
    url: apiUrl(`items/${encodeURIComponent(this.id())}`),
    context: new HttpContext().set(SILENT_ERRORS, true),
  }));
  protected readonly item = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly isSeries = computed(() => this.item()?.media.type === 'Series');
  protected readonly isMovie = computed(() => this.item()?.media.type === 'Movie');
  protected readonly isEpisode = computed(() => this.item()?.media.type === 'Episode');
  protected readonly error = computed(() => {
    const error = this.detail.error();
    if (!error) return null;
    return 'status' in error && (error.status === 404 || error.status === 400) ? $localize`Ce média n’existe pas ou plus.` : apiErrorMessage(error);
  });
  protected readonly back = computed(() => {
    const series = this.isEpisode() ? this.item()?.series : null;
    if (series) return { link: `/series/${series.id}`, label: $localize`Retour à « ${series.name}:series: »` };
    return this.isSeries() ? { link: '/series', label: $localize`Retour aux séries` } : { link: '/films', label: $localize`Retour aux films` };
  });

  /** Identifiant d'un film, d'une série ou d'un épisode chargés ; `undefined` sinon (pas de requête de statistiques). */
  private readonly mediaId = computed(() => (this.isMovie() || this.isSeries() || this.isEpisode() ? this.item()!.media.id : undefined));
  private readonly params = computed(() => {
    const id = this.mediaId();
    return id ? { ...periodParams(this.period()), itemId: id } : undefined;
  });

  protected readonly stats = httpResource<ItemStatsResponse>(() => {
    const id = this.mediaId();
    return id ? apiUrl(`items/${id}/stats`) : undefined;
  });
  protected readonly overview = httpResource<StatsOverviewResponse>(() => this.request('stats/overview'));
  protected readonly viewers = httpResource<TopUsersResponse>(() => this.request('stats/top-users', { sort: 'duration', limit: 10 }));
  /** Derniers visionnages (sans les lectures courtes, reprises regroupées), comme dans les statistiques. */
  protected readonly history = httpResource<HistoryWatchListResponse>(() => this.request('history/watches', { limit: 10, includeShort: 'false' }));
  protected readonly episodes = httpResource<SeriesEpisodesResponse>(() => (this.isSeries() ? apiUrl(`items/${this.item()!.media.id}/episodes`) : undefined));
  protected readonly timeseries = httpResource<TimeseriesResponse>(() => {
    const base = this.params();
    if (!base) return undefined;
    const range = this.period();
    const params: Record<string, string> = { ...base, granularity: chartGranularity(range), groupBy: 'mediaType' };
    if (!range.from && !range.since) {
      if (!this.overview.hasValue()) return undefined;
      const first = this.overview.value().totals.firstWatchedAt;
      params['from'] = first ? toLocalDate(new Date(first)) : toLocalDate(new Date());
    }
    return { url: apiUrl('stats/timeseries'), params };
  });

  constructor() {
    // Lecture masquée ou supprimée depuis « Dernières lectures » : chiffres rechargés.
    reloadOnSessionChanges(() => [this.stats, this.overview, this.viewers, this.history, this.episodes, this.timeseries]);
  }

  protected readonly windows = computed(() =>
    (this.stats.hasValue() ? this.stats.value().windows : []).map((window) => ({
      key: window.key,
      label: WINDOW_LABELS[window.key],
      time: formatDuration(window.totalPlayMs),
      count: plural(window.watchCount, this.isSeries() ? $localize`épisode vu` : $localize`visionnage`, this.isSeries() ? $localize`épisodes vus` : $localize`visionnages`),
    })),
  );

  protected readonly totals = computed(() => (this.overview.hasValue() ? this.overview.value().totals : null));
  /**
   * Chiffres à droite de l'anneau : spectateurs, première et dernière lecture. Pas de temps de
   * visionnage : il répéterait l'une des colonnes du dessus (aujourd'hui, 7 jours, 30 jours,
   * depuis toujours).
   */
  protected readonly keyFigures = computed<KeyFigure[]>(() => {
    const totals = this.totals();
    return [
      { label: $localize`Spectateurs`, value: totals?.userCount.toLocaleString(activeLocale()) ?? null },
      { label: $localize`Première lecture`, value: totals ? (totals.firstWatchedAt ? formatRelativeTime(totals.firstWatchedAt) : $localize`Jamais`) : null },
      { label: $localize`Dernière lecture`, value: totals ? (totals.lastWatchedAt ? formatRelativeTime(totals.lastWatchedAt) : $localize`Jamais`) : null },
    ];
  });

  /** Informations du film ou de l'épisode, ou contenu de la série. */
  protected readonly facts = computed(() => {
    const item = this.item();
    if (!item) return [];
    const facts: { label: string; value: string }[] = [];
    if (item.media.type === 'Episode') {
      if (item.series) facts.push({ label: $localize`Série`, value: item.series.name });
      if (item.media.parentIndexNumber !== null) facts.push({ label: $localize`Saison`, value: String(item.media.parentIndexNumber) });
      if (item.media.indexNumber !== null) facts.push({ label: $localize`Épisode`, value: String(item.media.indexNumber) });
    }
    if (item.content) {
      facts.push({ label: $localize`Saisons`, value: item.content.seasonCount.toLocaleString(activeLocale()) });
      facts.push({ label: $localize`Épisodes`, value: item.content.episodeCount.toLocaleString(activeLocale()) });
      facts.push({ label: $localize`Taille`, value: formatBytes(item.content.sizeBytes) });
    }
    facts.push({ label: $localize`Bibliothèque`, value: item.library?.name ?? $localize`Inconnue` });
    return facts;
  });

  /** Requête de statistiques sur ce média ; `undefined` (pas de requête) tant qu'il n'est pas connu. */
  private request(path: string, extra: Record<string, string | number> = {}) {
    const params = this.params();
    return params ? { url: apiUrl(path), params: { ...params, ...extra } } : undefined;
  }
}
