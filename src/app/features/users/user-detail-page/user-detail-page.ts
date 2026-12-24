import { DatePipe } from '@angular/common';
import { HttpContext, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type {
  HeatmapResponse,
  HistoryWatchListResponse,
  SessionBreakdownResponse,
  StatsOverviewResponse,
  StatsWindowKey,
  TimeseriesResponse,
  TopMediaResponse,
  UserListResponse,
  UserStatsResponse,
} from '@contracts';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { SILENT_ERRORS, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { chartGranularity, periodParams } from '../../../core/api/stats-query';
import { ThemeService } from '../../../core/theme/theme.service';
import type { PeriodRange } from '../../../interfaces/period-range';
import type { ShareEntry } from '../../../interfaces/share-entry';
import { formatDuration, formatOrdinal, formatRelativeTime } from '../../../shared/pipes/format';
import { RelativeTimePipe } from '../../../shared/pipes/format.pipes';
import { ActivityChart } from '../../../shared/ui/activity-chart/activity-chart';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { Heatmap } from '../../../shared/ui/heatmap/heatmap';
import { LibraryPicker, readStoredLibrary } from '../../../shared/ui/library-picker/library-picker';
import { PeriodPicker, initialPeriod, toLocalDate } from '../../../shared/ui/period-picker/period-picker';
import { RankedMedia } from '../../../shared/ui/ranked-media/ranked-media';
import { RecentActivity } from '../../../shared/ui/recent-activity/recent-activity';
import { mediaTypeRank, sessionSources, shareCaption, shareEntries } from '../../../shared/ui/share-list/share-entries';
import { ShareList } from '../../../shared/ui/share-list/share-list';
import type { KeyFigure } from '../../../interfaces/key-figure';
import { Divider } from '@openng/optimus-ui/divider';
import { KeyFigures } from '../../../shared/ui/key-figures/key-figures';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { HistoryState, defaultHistoryFilters } from '../../history/history-state';
import { USERS_LIBRARY_KEY, USERS_PERIOD_KEY } from '../users-page/users-page';
import { UserTags } from '../user-tags/user-tags';
import { reloadOnSessionChanges } from '../../../core/history/session-actions';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';

const MEDIA_TYPE_LABELS: Record<string, string> = { Movie: $localize`Films`, Episode: $localize`Séries`, Other: $localize`Autres` };
const WINDOW_LABELS: Record<StatsWindowKey, string> = { today: $localize`Aujourd’hui`, last7Days: $localize`7 derniers jours`, last30Days: $localize`30 derniers jours`, all: $localize`Depuis toujours` };

const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/**
 * Fiche d'un utilisateur (`/utilisateurs/:id`) : chiffres sur la période et rang, activité dans le
 * temps, carte de chaleur, films et séries préférés, répartitions et dernières lectures.
 * La période et la bibliothèque sont celles de la liste des utilisateurs. Un utilisateur inconnu
 * affiche un message (sans notification) et aucune autre requête n'est lancée.
 */
@Component({
  selector: 'app-user-detail-page',
  imports: [
    DatePipe, RelativeTimePipe, RouterLink, ButtonDirective, ButtonIcon, ButtonLabel, Card, Skeleton,
    ActivityChart, EmptyState, Heatmap, LibraryPicker, PeriodPicker, RankedMedia, RecentActivity, ShareList, KeyFigures, Divider, UserAvatar, UserTags,
  ],
  templateUrl: './user-detail-page.html',
  styleUrl: './user-detail-page.css',
})
export class UserDetailPage {
  protected heatmapLabel(user: string): string {
    return $localize`Visionnages de ${user}:user: par jour et par heure`;
  }

  /** Identifiant Jellyfin de l'utilisateur (paramètre de l'adresse). */
  readonly id = input.required<string>();
  private readonly historyState = inject(HistoryState);
  private readonly theme = inject(ThemeService);

  protected readonly periodKey = USERS_PERIOD_KEY;
  protected readonly libraryKey = USERS_LIBRARY_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(USERS_PERIOD_KEY));
  protected readonly library = signal<string | null>(readStoredLibrary(USERS_LIBRARY_KEY));

  /** Fiche (identité, fenêtres) : indépendante de la période. */
  protected readonly profile = httpResource<UserStatsResponse>(() => ({
    url: apiUrl(`users/${encodeURIComponent(this.id())}/stats`),
    context: new HttpContext().set(SILENT_ERRORS, true),
  }));
  protected readonly user = computed(() => (this.profile.hasValue() ? this.profile.value().user : null));
  protected readonly error = computed(() => {
    const error = this.profile.error();
    if (!error) return null;
    return 'status' in error && (error.status === 404 || error.status === 400) ? $localize`Cet utilisateur n’existe pas ou plus.` : apiErrorMessage(error);
  });

  private readonly libraryParam = computed((): Record<string, string> => {
    const id = this.library();
    return id === null ? {} : { libraryId: id };
  });
  /** Paramètres communs des statistiques ; `undefined` tant que l'utilisateur n'est pas connu. */
  private readonly params = computed(() => {
    const user = this.user();
    return user ? { ...periodParams(this.period()), ...this.libraryParam(), userId: user.id } : undefined;
  });

  protected readonly overview = httpResource<StatsOverviewResponse>(() => this.request('stats/overview'));
  /** Classement de tous les utilisateurs sur la même période : rang et nombre d'actifs. */
  protected readonly ranking = httpResource<UserListResponse>(() => {
    const params = this.params();
    if (!params) return undefined;
    const { userId: _userId, ...scope } = params;
    return { url: apiUrl('users'), params: scope };
  });
  protected readonly heatmap = httpResource<HeatmapResponse>(() => this.request('stats/heatmap'));
  protected readonly topMovies = httpResource<TopMediaResponse>(() => this.request('stats/top-media', { type: 'Movie', limit: 5 }));
  protected readonly topSeries = httpResource<TopMediaResponse>(() => this.request('stats/top-media', { type: 'Series', limit: 5 }));
  protected readonly clients = httpResource<SessionBreakdownResponse>(() => this.request('stats/top-clients', { limit: 100 }));
  /** Derniers visionnages (sans les lectures courtes, reprises regroupées), comme dans les statistiques. */
  protected readonly history = httpResource<HistoryWatchListResponse>(() => this.request('history/watches', { limit: 10, includeShort: 'false' }));

  /** Activité : granularité adaptée à la période ; pour « Tout », à partir du premier visionnage de l'utilisateur. */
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
    reloadOnSessionChanges(() => [this.profile, this.overview, this.ranking, this.heatmap, this.topMovies, this.topSeries, this.clients, this.history, this.timeseries]);
  }

  protected readonly windows = computed(() =>
    (this.profile.hasValue() ? this.profile.value().windows : []).map((window) => ({
      key: window.key,
      label: WINDOW_LABELS[window.key],
      time: formatDuration(window.totalPlayMs),
      count: plural(window.watchCount, $localize`visionnage`, $localize`visionnages`),
    })),
  );
  protected readonly firstWatchedAt = computed(() => (this.profile.hasValue() ? this.profile.value().totals.firstWatchedAt : null));
  protected readonly lastWatchedAt = computed(() => (this.profile.hasValue() ? this.profile.value().totals.lastWatchedAt : null));

  protected readonly totals = computed(() => (this.overview.hasValue() ? this.overview.value().totals : null));

  /** Rang par temps (« 2e sur 5 ») et, en précision, par nombre de visionnages. */
  private readonly entry = computed(() => {
    if (!this.ranking.hasValue()) return null;
    return this.ranking.value().items.find((item) => item.user.id === this.id()) ?? null;
  });
  protected readonly rankValue = computed(() => {
    if (!this.ranking.hasValue()) return null;
    const rank = this.entry()?.rank.duration;
    return rank ? $localize`${formatOrdinal(rank)}:rank: sur ${this.ranking.value().activeUserCount}:total:` : '—';
  });
  protected readonly rankHint = computed(() => {
    const plays = this.entry()?.rank.plays;
    return plays ? $localize`par temps · ${formatOrdinal(plays)}:rank: en visionnages` : $localize`Aucun visionnage sur la période`;
  });

  /**
   * Chiffres à droite de l'anneau : médias regardés, dernière lecture et classement (chargé à part).
   * Pas de temps de visionnage : il répéterait l'une des colonnes du dessus (aujourd'hui, 7 jours,
   * 30 jours, depuis toujours).
   */
  protected readonly keyFigures = computed<KeyFigure[]>(() => {
    const totals = this.totals();
    return [
      { label: $localize`Médias regardés`, value: totals?.itemCount.toLocaleString(activeLocale()) ?? null, hint: $localize`Films et épisodes distincts` },
      { label: $localize`Dernière lecture`, value: totals ? (totals.lastWatchedAt ? formatRelativeTime(totals.lastWatchedAt) : $localize`Jamais`) : null },
      { label: $localize`Classement`, value: this.rankValue(), hint: this.rankHint(), loading: this.ranking.isLoading() },
    ];
  });

  /** Mesure des répartitions : réglage de Paramètres → Apparence. */
  private readonly shareMeasure = this.theme.shareMeasure;
  protected readonly watchCaption = computed(() => shareCaption(this.shareMeasure(), 'visionnage'));
  protected readonly sessionCaption = computed(() => shareCaption(this.shareMeasure(), 'lecture'));

  /** Films et épisodes dans les couleurs du graphique d'activité. */
  protected readonly mediaTypes = computed<ShareEntry[]>(() =>
    shareEntries(
      [...(this.overview.hasValue() ? this.overview.value().byMediaType : [])].sort((a, b) => mediaTypeRank(a.mediaType) - mediaTypeRank(b.mediaType)).map((entry) => ({
        label: MEDIA_TYPE_LABELS[entry.mediaType] ?? entry.mediaType,
        count: entry.watchCount,
        totalPlayMs: entry.totalPlayMs,
        ...(entry.mediaType === 'Movie' || entry.mediaType === 'Episode' ? { color: this.theme.chartColors()[entry.mediaType] } : {}),
      })),
      this.shareMeasure(),
      'visionnage',
      { sort: false },
    ),
  );
  protected readonly libraries = computed<ShareEntry[]>(() =>
    shareEntries(
      (this.overview.hasValue() ? this.overview.value().byLibrary : []).map((entry) => ({
        label: entry.libraryId === null ? $localize`Inconnue` : entry.name,
        count: entry.watchCount,
        totalPlayMs: entry.totalPlayMs,
        ...(entry.libraryId === null ? { unknown: true } : {}),
      })),
      this.shareMeasure(),
      'visionnage',
      { fold: true },
    ),
  );
  protected readonly clientEntries = computed<ShareEntry[]>(() =>
    shareEntries(sessionSources(this.clients.hasValue() ? this.clients.value().items : undefined), this.shareMeasure(), 'lecture', { fold: true }),
  );

  /** Requête de statistiques sur cet utilisateur ; `undefined` (pas de requête) tant qu'il n'est pas connu. */
  private request(path: string, extra: Record<string, string | number> = {}) {
    const params = this.params();
    return params ? { url: apiUrl(path), params: { ...params, ...extra } } : undefined;
  }

  /** Prépare l'historique filtré sur cet utilisateur (et la bibliothèque choisie), avant d'y aller. */
  protected openHistory(): void {
    this.historyState.filters.set({ ...defaultHistoryFilters(), userIds: [this.id()], libraryId: this.library() });
    this.historyState.table.update((table) => ({ ...table, first: 0 }));
  }
}
