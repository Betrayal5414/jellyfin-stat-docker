import { httpResource } from '@angular/common/http';
import { Component, computed, input, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { HistoryFiltersResponse, StatsOverviewResponse } from '@contracts';
import { Select } from '@openng/optimus-ui/select';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { apiUrl } from '../../../core/api/api';
import { reportParams } from '../../../core/api/stats-query';
import { storedSignal } from '../../../core/storage/stored-signal';
import type { BarsSetting } from '../../../interfaces/bars-setting';
import type { PeriodRange } from '../../../interfaces/period-range';
import type { ReportFilters } from '../../../interfaces/report-filters';
import { LibraryPicker, readStoredLibrary } from '../../../shared/ui/library-picker/library-picker';
import { PeriodPicker, initialPeriod } from '../../../shared/ui/period-picker/period-picker';
import { KeyFigures } from '../../../shared/ui/key-figures/key-figures';
import { ReportBreakdown } from '../report-breakdown/report-breakdown';
import { ReportComparison } from '../report-comparison/report-comparison';
import { ReportEvolution } from '../report-evolution/report-evolution';
import { ReportHabits } from '../report-habits/report-habits';

/** Période choisie sur la page Rapports. */
export const REPORTS_PERIOD_KEY = 'jfs-reports-period';
/** Bibliothèque choisie sur la page Rapports. */
export const REPORTS_LIBRARY_KEY = 'jfs-reports-library';

type ReportTab = 'evolution' | 'comparison' | 'habits' | 'breakdown';
const TAB_SLUGS: Record<string, ReportTab> = { evolution: 'evolution', comparaison: 'comparison', habitudes: 'habits', repartitions: 'breakdown' };

/**
 * Page « Rapports » : filtres communs (période, bibliothèque, utilisateur, type), chiffres clés, puis
 * quatre onglets (évolution, comparaison, habitudes, répartitions). Seul l'onglet ouvert est créé et
 * charge ses données.
 */
@Component({
  selector: 'app-reports-page',
  imports: [FormsModule, Select, TabsModule, LibraryPicker, PeriodPicker, KeyFigures, ReportBreakdown, ReportComparison, ReportEvolution, ReportHabits],
  templateUrl: './reports-page.html',
  styleUrl: './reports-page.css',
})
export class ReportsPage {
  protected readonly periodKey = REPORTS_PERIOD_KEY;
  protected readonly libraryKey = REPORTS_LIBRARY_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(REPORTS_PERIOD_KEY, '12m'));
  protected readonly library = signal<string | null>(readStoredLibrary(REPORTS_LIBRARY_KEY));
  protected readonly userId = signal<string | null>(null);
  protected readonly mediaType = signal<'Movie' | 'Episode' | null>(null);
  /** Réglage « Barres » (taille des barres), commun aux onglets Évolution et Comparaison, mémorisé. */
  protected readonly bars = storedSignal<BarsSetting>('jfs-reports-bars', ['auto', 'hour', 'day', 'week', 'month', 'year'], 'auto');
  /** Onglet demandé par l'adresse (`?onglet=comparaison`), lien direct vers un onglet. */
  readonly onglet = input<string>();
  protected readonly tab = linkedSignal<ReportTab>(() => TAB_SLUGS[this.onglet() ?? ''] ?? 'evolution');
  /** Onglets posés sur le fond de la page (les cartes du contenu portent leur propre fond). */
  protected readonly tabsTokens = {
    tablist: { background: 'transparent' },
    tabpanel: { background: 'transparent', padding: '1.25rem 0 0 0' },
    navButton: { background: 'var(--p-content-background)' },
  };

  protected readonly filters = computed<ReportFilters>(() => ({
    period: this.period(),
    libraryId: this.library(),
    userId: this.userId(),
    mediaType: this.mediaType(),
  }));

  protected readonly overview = httpResource<StatsOverviewResponse>(() => ({ url: apiUrl('stats/overview'), params: reportParams(this.filters()) }));
  private readonly filterValues = httpResource<HistoryFiltersResponse>(() => apiUrl('history/filters'));

  protected readonly users = computed(() => this.filterValues.value()?.users ?? []);
  protected readonly mediaTypes = [
    { label: $localize`Films`, value: 'Movie' },
    { label: $localize`Séries`, value: 'Episode' },
  ];
  protected readonly tabs: { value: ReportTab; label: string; icon: string }[] = [
    { value: 'evolution', label: $localize`Évolution`, icon: 'ti ti-chart-bar' },
    { value: 'comparison', label: $localize`Comparaison`, icon: 'ti ti-arrows-diff' },
    { value: 'habits', label: $localize`Habitudes`, icon: 'ti ti-calendar-time' },
    { value: 'breakdown', label: $localize`Répartitions`, icon: 'ti ti-chart-pie' },
  ];

  /** Premier visionnage des filtres choisis : début des graphiques de « Tout ». */
  protected readonly firstWatchedAt = computed(() => (this.overview.hasValue() ? this.overview.value().totals.firstWatchedAt : null));
  protected readonly totals = computed(() => (this.overview.hasValue() ? this.overview.value().totals : null));

  protected selectTab(value: string | number | undefined): void {
    if (value === 'evolution' || value === 'comparison' || value === 'habits' || value === 'breakdown') this.tab.set(value);
  }
}
