import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { CompareResponse, StatsGranularity, TimeseriesResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { DatePicker } from '@openng/optimus-ui/datepicker';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';
import { apiUrl } from '../../../core/api/api';
import { BAR_LABELS, autoGranularity, availableGranularities, reportParams, usefulGranularities } from '../../../core/api/stats-query';
import { PHONE_BUTTONS_PT } from '../../../core/responsive/phone-buttons';
import { storedSignal } from '../../../core/storage/stored-signal';
import type { BarsSetting } from '../../../interfaces/bars-setting';
import type { TrendMeasure } from '../../../interfaces/trend-measure';
import type { ReportFilters } from '../../../interfaces/report-filters';
import { activeLocale } from '../../../core/i18n/active-language';
import { formatDuration, formatPercent } from '../../../shared/pipes/format';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { customRange } from '../../../shared/ui/period-picker/period-picker';
import { ThemeService } from '../../../core/theme/theme.service';
import { COMPARISON_COLORS, ComparisonChart } from '../comparison-chart/comparison-chart';
import { SelectionPill } from '../../../shared/ui/selection-pill/selection-pill';

/** Évolution en clair : « +12,5 % », « −50 % », « stable » ; `null` (référence vide) : « nouveau » ou « — ». */
export function changeLabel(change: number | null, current: number): string {
  if (change === null) return current > 0 ? $localize`nouveau` : '—';
  if (change === 0) return $localize`stable`;
  const value = Math.abs(change).toLocaleString(activeLocale(), { maximumFractionDigits: 1 });
  return formatPercent(`${change > 0 ? '+' : '−'}${value}`);
}

const shortDate = (date: string | null) => (date ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}` : '…');

/** Période en dates courtes : « du 22/11 au 21/12/2026 », l'année répétée seulement si elle change. */
export function rangeLabel(from: string | null, to: string | null): string {
  const start = from && to && from.slice(0, 4) === to.slice(0, 4) ? `${from.slice(8, 10)}/${from.slice(5, 7)}` : shortDate(from);
  return $localize`du ${start}:from: au ${shortDate(to)}:to:`;
}

/**
 * Onglet « Comparaison » : la période choisie contre la période de même durée juste avant, ou contre
 * une période de référence choisie librement. Chiffres des deux périodes avec leur évolution, puis
 * les deux courbes superposées. Il faut une période datée (ni « 24 h », ni « Tout »).
 */
@Component({
  selector: 'app-report-comparison',
  imports: [FormsModule, Card, DatePicker, SelectButton, SelectionPill, Skeleton, ToggleSwitch, ComparisonChart, EmptyState],
  templateUrl: './report-comparison.html',
  styleUrl: './report-comparison.css',
})
export class ReportComparison {
  protected readonly phoneButtons = PHONE_BUTTONS_PT;
  readonly filters = input.required<ReportFilters>();

  /** Réglage « Barres », commun aux onglets Évolution et Comparaison (porté par la page Rapports). */
  readonly bars = model<BarsSetting>('auto');
  protected readonly custom = signal(false);
  protected readonly referenceDates = signal<Date[] | null>(null);
  /** Mesure, mémorisée. */
  protected readonly metric = storedSignal<TrendMeasure>('jfs-reports-comparison-measure', ['time', 'count', 'mixed'], 'time');
  protected readonly metricOptions: { label: string; value: TrendMeasure }[] = [
    { label: $localize`Temps`, value: 'time' },
    { label: $localize`Visionnages`, value: 'count' },
    { label: $localize`Mélangé`, value: 'mixed' },
  ];

  /** Période choisie, si elle est datée. */
  protected readonly range = computed(() => {
    const { from, to } = this.filters().period;
    return from && to && !this.filters().period.since ? { from, to } : null;
  });
  /** Référence choisie librement (les deux dates sont nécessaires). */
  private readonly reference = computed(() => (this.custom() ? customRange(this.referenceDates()) : null));

  protected readonly compare = httpResource<CompareResponse>(() => {
    const range = this.range();
    if (!range) return undefined;
    if (this.custom() && !this.reference()) return undefined;
    const { since: _since, ...params } = reportParams(this.filters());
    const reference = this.reference();
    if (reference?.from && reference.to) Object.assign(params, { previousFrom: reference.from, previousTo: reference.to });
    return { url: apiUrl('stats/compare'), params };
  });

  /** Découpages utiles pour la période choisie (sans l'heure : la comparaison porte sur des jours entiers). */
  private readonly useful = computed<StatsGranularity[]>(() => {
    const range = this.range();
    return range ? usefulGranularities(range, null, range.to).filter((value) => value !== 'hour') : [];
  });
  protected readonly barOptions = computed<{ label: string; value: BarsSetting }[]>(() => [
    { label: $localize`Auto`, value: 'auto' },
    ...this.useful().map((value) => ({ label: BAR_LABELS[value], value })),
  ]);
  /** Choix affiché : « Auto » quand le découpage choisi n'est pas utile pour la période. */
  protected readonly barsShown = computed<BarsSetting>(() => {
    const bars = this.bars();
    return bars === 'auto' || this.useful().includes(bars) ? bars : 'auto';
  });

  /** Granularité commune aux deux courbes : celle du réglage « Barres », si elle est possible pour les deux périodes. */
  protected readonly granularity = computed((): StatsGranularity | null => {
    if (!this.compare.hasValue()) return null;
    const { current, previous } = this.compare.value();
    const today = current.period.to ?? '';
    const both = availableGranularities({ from: current.period.from, to: current.period.to }, null, today).filter((value) =>
      availableGranularities({ from: previous.period.from, to: previous.period.to }, null, today).includes(value) && value !== 'hour',
    );
    const shown = this.barsShown();
    const wanted = shown === 'auto' ? autoGranularity({ from: current.period.from, to: current.period.to }, null, today) : shown;
    return both.includes(wanted) ? wanted : (both[0] ?? 'month');
  });
  private series(side: 'current' | 'previous') {
    const granularity = this.granularity();
    if (!granularity || !this.compare.hasValue()) return undefined;
    const period = this.compare.value()[side].period;
    const { since: _since, from: _from, to: _to, ...filters } = reportParams(this.filters());
    return { url: apiUrl('stats/timeseries'), params: { ...filters, from: period.from ?? '', to: period.to ?? '', granularity, groupBy: 'none' } };
  }
  protected readonly currentSeries = httpResource<TimeseriesResponse>(() => this.series('current'));
  protected readonly previousSeries = httpResource<TimeseriesResponse>(() => this.series('previous'));

  protected readonly periods = computed(() => {
    if (!this.compare.hasValue()) return null;
    const { current, previous } = this.compare.value();
    return {
      current: rangeLabel(current.period.from, current.period.to),
      previous: rangeLabel(previous.period.from, previous.period.to),
    };
  });
  /** Couleurs des repères du sous-titre : celles des deux périodes dans le graphique. */
  private readonly theme = inject(ThemeService);
  protected readonly legendColors = computed(() => ({
    current: this.theme.chartColors().Movie,
    previous: (this.theme.isDark() ? COMPARISON_COLORS.dark : COMPARISON_COLORS.light).previous,
  }));

  protected readonly tiles = computed(() => {
    if (!this.compare.hasValue()) return [];
    const { current, previous, change } = this.compare.value();
    const count = (value: number) => value.toLocaleString(activeLocale());
    const tile = (label: string, now: number, before: number, evolution: number | null, format: (value: number) => string) => ({
      label,
      current: format(now),
      previous: format(before),
      change: changeLabel(evolution, now),
      trend: evolution === null || evolution === 0 ? 'flat' : evolution > 0 ? 'up' : 'down',
    });
    return [
      tile($localize`Temps de visionnage`, current.totals.totalPlayMs, previous.totals.totalPlayMs, change.totalPlayMs, formatDuration),
      tile($localize`Visionnages`, current.totals.watchCount, previous.totals.watchCount, change.watchCount, count),
      tile($localize`Terminés`, current.totals.completedCount, previous.totals.completedCount, change.completedCount, count),
      tile($localize`Utilisateurs actifs`, current.totals.userCount, previous.totals.userCount, change.userCount, count),
    ];
  });
}
