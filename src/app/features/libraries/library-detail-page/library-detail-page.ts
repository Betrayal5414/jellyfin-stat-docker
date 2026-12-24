import { HttpContext, httpResource } from '@angular/common/http';
import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type {
  HeatmapResponse,
  LibraryStatsResponse,
  StatsOverviewResponse,
  StatsWindowKey,
  TimeseriesResponse,
  TopMediaResponse,
  TopUsersResponse,
} from '@contracts';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tag } from '@openng/optimus-ui/tag';
import { SILENT_ERRORS, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { chartGranularity, periodParams } from '../../../core/api/stats-query';
import type { PeriodRange } from '../../../interfaces/period-range';
import { formatBytes, formatDuration, formatRelativeTime } from '../../../shared/pipes/format';
import type { KeyFigure } from '../../../interfaces/key-figure';
import { ActivityChart } from '../../../shared/ui/activity-chart/activity-chart';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { Heatmap } from '../../../shared/ui/heatmap/heatmap';
import { PeriodPicker, initialPeriod, toLocalDate } from '../../../shared/ui/period-picker/period-picker';
import { RankedMedia } from '../../../shared/ui/ranked-media/ranked-media';
import { RankedUsers } from '../../../shared/ui/ranked-users/ranked-users';
import { Divider } from '@openng/optimus-ui/divider';
import { KeyFigures } from '../../../shared/ui/key-figures/key-figures';
import { LIBRARIES_PERIOD_KEY } from '../libraries-page/libraries-page';
import { libraryContent, libraryType } from '../library-format';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';

const WINDOW_LABELS: Record<StatsWindowKey, string> = { today: $localize`Aujourd’hui`, last7Days: $localize`7 derniers jours`, last30Days: $localize`30 derniers jours`, all: $localize`Depuis toujours` };
const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/**
 * Fiche d'une bibliothèque (`/bibliotheques/:id`) : contenu et taille, chiffres de toujours et de
 * la période, activité, carte de chaleur, films, séries et utilisateurs les plus actifs.
 * Une bibliothèque inconnue affiche un message (sans notification) et aucune autre requête.
 */
@Component({
  selector: 'app-library-detail-page',
  imports: [
    RouterLink, ButtonDirective, ButtonIcon, ButtonLabel, Card, Skeleton, Tag,
    ActivityChart, EmptyState, Heatmap, PeriodPicker, RankedMedia, RankedUsers, KeyFigures, Divider,
  ],
  templateUrl: './library-detail-page.html',
  styleUrl: './library-detail-page.css',
})
export class LibraryDetailPage {
  protected heatmapLabel(library: string): string {
    return $localize`Visionnages de la bibliothèque ${library}:library: par jour et par heure`;
  }

  /** Identifiant Jellyfin de la bibliothèque (paramètre de l'adresse). */
  readonly id = input.required<string>();

  protected readonly periodKey = LIBRARIES_PERIOD_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(LIBRARIES_PERIOD_KEY));

  protected readonly profile = httpResource<LibraryStatsResponse>(() => ({
    url: apiUrl(`libraries/${encodeURIComponent(this.id())}/stats`),
    context: new HttpContext().set(SILENT_ERRORS, true),
  }));
  protected readonly library = computed(() => (this.profile.hasValue() ? this.profile.value().library : null));
  protected readonly error = computed(() => {
    const error = this.profile.error();
    if (!error) return null;
    return 'status' in error && (error.status === 404 || error.status === 400) ? $localize`Cette bibliothèque n’existe pas ou plus.` : apiErrorMessage(error);
  });

  private readonly params = computed(() => {
    const library = this.library();
    return library ? { ...periodParams(this.period()), libraryId: library.id } : undefined;
  });

  protected readonly overview = httpResource<StatsOverviewResponse>(() => this.request('stats/overview'));
  protected readonly heatmap = httpResource<HeatmapResponse>(() => this.request('stats/heatmap'));
  protected readonly topMovies = httpResource<TopMediaResponse>(() => (this.hasMovies() ? this.request('stats/top-media', { type: 'Movie', limit: 5 }) : undefined));
  protected readonly topSeries = httpResource<TopMediaResponse>(() => (this.hasSeries() ? this.request('stats/top-media', { type: 'Series', limit: 5 }) : undefined));
  protected readonly topUsers = httpResource<TopUsersResponse>(() => this.request('stats/top-users', { sort: 'duration', limit: 5 }));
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

  private readonly itemCounts = computed(() => (this.profile.hasValue() ? this.profile.value().itemCounts : {}));
  protected readonly hasMovies = computed(() => (this.itemCounts()['Movie'] ?? 0) > 0);
  protected readonly hasSeries = computed(() => (this.itemCounts()['Series'] ?? 0) > 0);
  protected readonly type = computed(() => libraryType(this.library()?.collectionType ?? null));
  protected readonly content = computed(() => {
    const parts = [libraryContent(this.itemCounts())];
    if (this.profile.hasValue() && this.profile.value().sizeBytes > 0) parts.push(formatBytes(this.profile.value().sizeBytes));
    return parts.join(' · ');
  });

  protected readonly windows = computed(() =>
    (this.profile.hasValue() ? this.profile.value().windows : []).map((window) => ({
      key: window.key,
      label: WINDOW_LABELS[window.key],
      time: formatDuration(window.totalPlayMs),
      count: plural(window.watchCount, $localize`visionnage`, $localize`visionnages`),
    })),
  );

  protected readonly totals = computed(() => (this.overview.hasValue() ? this.overview.value().totals : null));

  /**
   * Chiffres à droite de l'anneau. Pas de temps de visionnage : il répéterait l'une des colonnes
   * du dessus (aujourd'hui, 7 jours, 30 jours, depuis toujours). La dernière lecture à sa place,
   * comme sur la fiche d'un média.
   */
  protected readonly keyFigures = computed<KeyFigure[]>(() => {
    const totals = this.totals();
    return [
      { label: $localize`Utilisateurs actifs`, value: totals?.userCount.toLocaleString(activeLocale()) ?? null },
      { label: $localize`Médias regardés`, value: totals?.itemCount.toLocaleString(activeLocale()) ?? null, hint: $localize`Films et épisodes distincts` },
      { label: $localize`Dernière lecture`, value: totals ? (totals.lastWatchedAt ? formatRelativeTime(totals.lastWatchedAt) : $localize`Jamais`) : null },
    ];
  });

  /** Requête de statistiques sur cette bibliothèque ; `undefined` (pas de requête) tant qu'elle n'est pas connue. */
  private request(path: string, extra: Record<string, string | number> = {}) {
    const params = this.params();
    return params ? { url: apiUrl(path), params: { ...params, ...extra } } : undefined;
  }
}
