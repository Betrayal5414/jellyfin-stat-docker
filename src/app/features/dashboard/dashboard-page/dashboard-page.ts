import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import type {
  HistoryWatchListResponse,
  RecentlyAddedResponse,
  SessionBreakdownResponse,
  StatsOverviewResponse,
  TimeseriesResponse,
  TopMediaResponse,
} from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { apiUrl } from '../../../core/api/api';
import { chartGranularity, periodParams } from '../../../core/api/stats-query';
import { stackedLayout } from '../../../core/responsive/media-query';
import { ThemeService } from '../../../core/theme/theme.service';
import type { PeriodRange } from '../../../interfaces/period-range';
import type { ShareEntry } from '../../../interfaces/share-entry';
import { playMethodLabel } from '../../../shared/pipes/format';
import { mediaTypeRank, sessionSources, shareCaption, shareEntries } from '../../../shared/ui/share-list/share-entries';
import { LibraryPicker, readStoredLibrary } from '../../../shared/ui/library-picker/library-picker';
import { PeriodPicker, initialPeriod, toLocalDate } from '../../../shared/ui/period-picker/period-picker';
import { KeyFigures } from '../../../shared/ui/key-figures/key-figures';
import { ActivityChart } from '../../../shared/ui/activity-chart/activity-chart';
import { RankedMedia } from '../../../shared/ui/ranked-media/ranked-media';
import { RecentActivity } from '../../../shared/ui/recent-activity/recent-activity';
import { RECENTLY_ADDED_LIMIT, RecentlyAdded } from '../recently-added/recently-added';
import { ShareList } from '../../../shared/ui/share-list/share-list';
import { reloadOnSessionChanges } from '../../../core/history/session-actions';

/** Clé de mémorisation de la période choisie sur le tableau de bord. */
export const DASHBOARD_PERIOD_KEY = 'jfs-dashboard-period';
/** Clé de mémorisation de la bibliothèque choisie sur le tableau de bord. */
export const DASHBOARD_LIBRARY_KEY = 'jfs-dashboard-library';

const MEDIA_TYPE_LABELS: Record<string, string> = { Movie: $localize`Films`, Episode: $localize`Séries`, Other: $localize`Autres` };


/**
 * Tableau de bord : chiffres clés, activité, classements, répartitions, dernières lectures et ajouts
 * récents, chacun dans une carte Optimus (p-card). Toutes les sections suivent la bibliothèque
 * choisie ; toutes sauf les dernières lectures et les ajouts récents suivent la période.
 */
@Component({
  selector: 'app-dashboard-page',
  imports: [NgTemplateOutlet, Card, PeriodPicker, LibraryPicker, KeyFigures, ActivityChart, RankedMedia, RecentActivity, RecentlyAdded, ShareList],
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.css',
})
export class DashboardPage {
  private readonly theme = inject(ThemeService);
  /** Cartes empilées (téléphone, tablette) : « Répartition » passe après les dernières lectures. */
  protected readonly stacked = stackedLayout();
  protected readonly periodKey = DASHBOARD_PERIOD_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(DASHBOARD_PERIOD_KEY));
  protected readonly libraryKey = DASHBOARD_LIBRARY_KEY;
  /** Bibliothèque choisie ; `null` = toutes. */
  protected readonly library = signal<string | null>(readStoredLibrary(DASHBOARD_LIBRARY_KEY));
  /** Filtre de bibliothèque, à ajouter aux paramètres de chaque requête. */
  private readonly libraryParam = computed((): Record<string, string> => {
    const id = this.library();
    return id === null ? {} : { libraryId: id };
  });
  private readonly params = computed(() => ({ ...periodParams(this.period()), ...this.libraryParam() }));

  protected readonly overview = httpResource<StatsOverviewResponse>(() => ({ url: apiUrl('stats/overview'), params: this.params() }));
  protected readonly topMovies = httpResource<TopMediaResponse>(() => ({ url: apiUrl('stats/top-media'), params: { ...this.params(), type: 'Movie', limit: 5 } }));
  protected readonly topSeries = httpResource<TopMediaResponse>(() => ({ url: apiUrl('stats/top-media'), params: { ...this.params(), type: 'Series', limit: 5 } }));
  protected readonly playMethods = httpResource<SessionBreakdownResponse>(() => ({ url: apiUrl('stats/play-methods'), params: this.params() }));
  protected readonly topClients = httpResource<SessionBreakdownResponse>(() => ({ url: apiUrl('stats/top-clients'), params: { ...this.params(), limit: 100 } }));
  /** Derniers visionnages (sans les lectures courtes, reprises regroupées), comme dans les statistiques. */
  protected readonly history = httpResource<HistoryWatchListResponse>(() => ({ url: apiUrl('history/watches'), params: { ...this.libraryParam(), limit: 8, includeShort: 'false' } }));
  protected readonly recentMovies = httpResource<RecentlyAddedResponse>(() => ({ url: apiUrl('items/recently-added'), params: { ...this.libraryParam(), type: 'Movie', limit: RECENTLY_ADDED_LIMIT } }));
  protected readonly recentEpisodes = httpResource<RecentlyAddedResponse>(() => ({ url: apiUrl('items/recently-added'), params: { ...this.libraryParam(), type: 'Episode', limit: RECENTLY_ADDED_LIMIT } }));

  /**
   * Activité : granularité adaptée à la période. Pour « Tout », la courbe commence au premier
   * visionnage (connu par la vue d'ensemble), donc la requête attend celle-ci.
   */
  protected readonly timeseries = httpResource<TimeseriesResponse>(() => {
    const range = this.period();
    const granularity = chartGranularity(range);
    const params: Record<string, string> = { ...periodParams(range), ...this.libraryParam(), granularity, groupBy: 'mediaType' };
    if (!range.from && !range.since) {
      if (!this.overview.hasValue()) return undefined;
      const first = this.overview.value().totals.firstWatchedAt;
      params['from'] = first ? toLocalDate(new Date(first)) : toLocalDate(new Date());
    }
    return { url: apiUrl('stats/timeseries'), params };
  });

  constructor() {
    // Lecture masquée ou supprimée depuis « Dernières lectures » : chiffres rechargés.
    reloadOnSessionChanges(() => [this.overview, this.topMovies, this.topSeries, this.playMethods, this.topClients, this.history, this.timeseries]);
  }

  protected readonly totals = computed(() => (this.overview.hasValue() ? this.overview.value().totals : null));

  /** Mesure des répartitions : réglage de Paramètres → Apparence. */
  private readonly shareMeasure = this.theme.shareMeasure;
  protected readonly watchCaption = computed(() => shareCaption(this.shareMeasure(), 'visionnage'));
  protected readonly sessionCaption = computed(() => shareCaption(this.shareMeasure(), 'lecture'));
  protected readonly clientsCaption = computed(() => $localize`${this.sessionCaption()}:caption:, par application`);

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
        // « Bibliothèque inconnue » raccourci : la colonne de la carte est étroite.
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
  protected readonly methods = computed(() =>
    shareEntries(sessionSources(this.playMethods.hasValue() ? this.playMethods.value().items : undefined, playMethodLabel), this.shareMeasure(), 'lecture'),
  );
  protected readonly clients = computed(() =>
    shareEntries(sessionSources(this.topClients.hasValue() ? this.topClients.value().items : undefined), this.shareMeasure(), 'lecture', { fold: true }),
  );
}
