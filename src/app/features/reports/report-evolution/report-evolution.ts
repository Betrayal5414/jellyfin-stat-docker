import { type HttpResourceRef, httpResource } from '@angular/common/http';
import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { StatsGranularity, StatsGroupBy, TimeseriesResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { apiUrl } from '../../../core/api/api';
import { BAR_LABELS, autoGranularity, reportParams, usefulGranularities } from '../../../core/api/stats-query';
import { PHONE_BUTTONS_PT } from '../../../core/responsive/phone-buttons';
import { storedSignal } from '../../../core/storage/stored-signal';
import type { BarsSetting } from '../../../interfaces/bars-setting';
import type { TrendMeasure } from '../../../interfaces/trend-measure';
import type { ReportFilters } from '../../../interfaces/report-filters';
import { toLocalDate } from '../../../shared/ui/period-picker/period-picker';
import { TrendChart } from '../../../shared/ui/trend-chart/trend-chart';
import { SelectionPill } from '../../../shared/ui/selection-pill/selection-pill';

/**
 * Onglet « Évolution » : temps, visionnages ou les deux (« Mélangé ») par heure, jour, semaine, mois ou année (réglage
 * « Barres » : « Auto » par défaut, et seulement les découpages utiles pour la période), en trois graphiques sur la même page :
 * films et épisodes, bibliothèques, utilisateurs. Pour « Tout », les graphiques commencent au premier
 * visionnage.
 */
@Component({
  selector: 'app-report-evolution',
  imports: [FormsModule, Card, SelectButton, SelectionPill, TrendChart],
  templateUrl: './report-evolution.html',
  styleUrl: './report-evolution.css',
})
export class ReportEvolution {
  protected readonly phoneButtons = PHONE_BUTTONS_PT;
  readonly filters = input.required<ReportFilters>();
  /** Premier visionnage (filtres compris) : début de « Tout ». */
  readonly firstWatchedAt = input<string | null>(null);
  /** Vrai quand le premier visionnage est connu (sinon la requête de « Tout » attend). */
  readonly ready = input(true);

  private readonly today = toLocalDate(new Date());
  private readonly firstDate = computed(() => {
    const first = this.firstWatchedAt();
    return first ? toLocalDate(new Date(first)) : null;
  });
  /** Réglage « Barres », commun aux onglets Évolution et Comparaison (porté par la page Rapports). */
  readonly bars = model<BarsSetting>('auto');
  private readonly useful = computed(() => usefulGranularities(this.filters().period, this.firstDate(), this.today));
  private readonly auto = computed(() => autoGranularity(this.filters().period, this.firstDate(), this.today));
  protected readonly barOptions = computed<{ label: string; value: BarsSetting }[]>(() => [
    { label: $localize`Auto`, value: 'auto' },
    ...this.useful().map((value) => ({ label: BAR_LABELS[value], value })),
  ]);
  /** Choix affiché : « Auto » quand le découpage choisi n'est pas utile pour la période. */
  protected readonly barsShown = computed<BarsSetting>(() => {
    const bars = this.bars();
    return bars === 'auto' || this.useful().includes(bars) ? bars : 'auto';
  });
  protected readonly granularity = computed<StatsGranularity>(() => {
    const bars = this.barsShown();
    return bars === 'auto' ? this.auto() : bars;
  });
  /** Mesure, mémorisée. */
  protected readonly metric = storedSignal<TrendMeasure>('jfs-reports-evolution-measure', ['time', 'count', 'mixed'], 'time');

  protected readonly metricOptions: { label: string; value: TrendMeasure }[] = [
    { label: $localize`Temps`, value: 'time' },
    { label: $localize`Visionnages`, value: 'count' },
    { label: $localize`Mélangé`, value: 'mixed' },
  ];

  /** Les trois regroupements affichés ensemble, chacun dans sa carte. */
  protected readonly charts: { id: string; title: string; data: HttpResourceRef<TimeseriesResponse | undefined> }[] = [
    { id: 'media', title: $localize`Films et séries`, data: this.timeseriesBy('mediaType') },
    { id: 'libraries', title: $localize`Bibliothèques`, data: this.timeseriesBy('library') },
    { id: 'users', title: $localize`Utilisateurs`, data: this.timeseriesBy('user') },
  ];

  private timeseriesBy(groupBy: StatsGroupBy) {
    return httpResource<TimeseriesResponse>(() => {
      const filters = this.filters();
      const params: Record<string, string> = { ...reportParams(filters), granularity: this.granularity(), groupBy };
      if (!filters.period.from && !filters.period.since) {
        if (!this.ready()) return undefined;
        params['from'] = this.firstDate() ?? this.today;
      }
      return { url: apiUrl('stats/timeseries'), params };
    });
  }
}
