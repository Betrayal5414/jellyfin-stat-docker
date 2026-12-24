import { Component, computed, inject, input } from '@angular/core';
import type { TimeseriesResponse } from '@contracts';
import { UIChart } from '@openng/optimus-ui/chart';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { periodLabel, periodLongLabel, periodTouchLabel } from '../../../core/api/stats-query';
import { phoneLayout } from '../../../core/responsive/media-query';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ChartMetric } from '../../../interfaces/chart-metric';
import type { ChartPanel } from '../../../interfaces/chart-panel';
import type { TrendMeasure } from '../../../interfaces/trend-measure';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';
import { formatDuration, labelled } from '../../../shared/pipes/format';
import { PhoneChart } from '../../../shared/ui/phone-chart/phone-chart';

const HOUR_MS = 3_600_000;
export const COMPARISON_COLORS = {
  light: { previous: '#71717a', text: '#64748b', grid: '#e2e8f0' },
  dark: { previous: '#a1a1aa', text: '#a1a1aa', grid: 'rgba(255, 255, 255, 0.08)' },
} as const;

const sumOf = (data: TimeseriesResponse | undefined, index: number, metric: ChartMetric) =>
  (data?.series ?? []).reduce((total, serie) => total + (metric === 'time' ? (serie.values[index]?.totalPlayMs ?? 0) : (serie.values[index]?.watchCount ?? 0)), 0);
const plays = (count: number) => countLabel(count, { one: $localize`visionnage`, other: $localize`visionnages` });

/**
 * Deux périodes superposées, alignées sur leur rang (1er jour, 2e jour…), sous les dates de la période choisie : la période choisie dans la
 * couleur d'accentuation, la référence en gris (pointillés pour les courbes). En « Mélangé » (comme le
 * graphique d'activité du tableau de bord) : visionnages en barres côte à côte, temps en courbes sur un
 * second axe ; sur téléphone (`phone-chart`), un graphique par mesure, l'un sous l'autre. Tableau équivalent pour les lecteurs d'écran.
 */
@Component({
  selector: 'app-comparison-chart',
  imports: [UIChart, Skeleton, PhoneChart],
  templateUrl: './comparison-chart.html',
  styleUrl: './comparison-chart.css',
})
export class ComparisonChart {
  readonly current = input<TimeseriesResponse | undefined>();
  readonly previous = input<TimeseriesResponse | undefined>();
  readonly metric = input<TrendMeasure>('time');
  readonly loading = input(false);
  private readonly theme = inject(ThemeService);
  protected readonly phone = phoneLayout();

  protected readonly mixed = computed(() => this.metric() === 'mixed');
  /** Nombre de points : la plus longue des deux périodes (les mois n'ont pas tous la même longueur). */
  private readonly length = computed(() => Math.max(this.current()?.periods.length ?? 0, this.previous()?.periods.length ?? 0));

  protected readonly rows = computed(() => {
    const current = this.current();
    const previous = this.previous();
    const metric = this.metric();
    const format = (data: TimeseriesResponse, index: number) =>
      metric === 'time'
        ? formatDuration(sumOf(data, index, 'time'))
        : metric === 'count'
          ? sumOf(data, index, 'count').toLocaleString(activeLocale())
          : $localize`${plays(sumOf(data, index, 'count'))}:watches:, ${formatDuration(sumOf(data, index, 'time'))}:time:`;
    const cell = (data: TimeseriesResponse | undefined, index: number) =>
      data?.periods[index] ? labelled(periodLongLabel(data.periods[index]!, data.granularity), format(data, index)) : '—';
    return Array.from({ length: this.length() }, (_, index) => ({ rank: index + 1, current: cell(current, index), previous: cell(previous, index) }));
  });

  protected readonly summary = computed(() =>
    this.mixed()
      ? $localize`Visionnages en barres et temps en courbes, période choisie et période de référence alignées point par point. Détail dans le tableau qui suit.`
      : $localize`Courbes de la période choisie et de la période de référence, alignées point par point. Détail dans le tableau qui suit.`,
  );

  /** Période choisie dans la couleur d'accentuation, comme les films ; courbes du temps en « Mélangé » comme sur le tableau de bord. */
  private colors() {
    const chart = this.theme.chartColors();
    return { ...(this.theme.isDark() ? COMPARISON_COLORS.dark : COMPARISON_COLORS.light), current: chart.Movie, line: chart.line };
  }

  /**
   * Axe du bas : les dates de la période choisie, le jour du mois pour une période en jours (« 23 », « 24 »…),
   * sinon le libellé court (« S48 », « déc. 2026 »). Rien au-delà de sa fin quand la référence est plus longue.
   */
  protected readonly labels = computed(() => {
    const current = this.current();
    return Array.from({ length: this.length() }, (_, index) => {
      const key = current?.periods[index];
      if (!key || !current) return '';
      return current.granularity === 'day' ? String(Number(key.slice(8, 10))) : periodLabel(key, current.granularity);
    });
  });
  /** Point touché sur téléphone : les deux dates comparées. */
  protected readonly touchLabels = computed(() => {
    const label = (data: TimeseriesResponse | undefined, index: number) => {
      const key = data?.periods[index];
      return key && data ? periodTouchLabel(key, data.granularity) : '—';
    };
    return this.labels().map((_, index) => $localize`${label(this.current(), index)}:current: · référence : ${label(this.previous(), index)}:previous:`);
  });

  /** Téléphone : un graphique par mesure ; visionnages en barres en « Mélangé », courbes sinon. */
  protected readonly panels = computed<ChartPanel[]>(() => {
    const colors = this.colors();
    const panel = (metric: ChartMetric, bars: boolean): ChartPanel => {
      const values = (data: TimeseriesResponse | undefined) => this.labels().map((_, index) => (data?.periods[index] ? sumOf(data, index, metric) : null));
      const dataset = (color: string) =>
        bars
          ? { type: 'bar', borderRadius: 4, maxBarThickness: 24, backgroundColor: color }
          : { type: 'line', borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 2, tension: 0.25 };
      return {
        title: metric === 'time' ? $localize`Temps` : $localize`Visionnages`,
        time: metric === 'time',
        stacked: false,
        bars,
        showTotal: false,
        series: [
          { label: $localize`Période choisie`, color: colors.current, values: values(this.current()), dataset: dataset(colors.current) },
          { label: $localize`Référence`, color: colors.previous, values: values(this.previous()), dataset: { ...dataset(colors.previous), ...(bars ? {} : { borderDash: [6, 4] }) } },
        ],
      };
    };
    const metric = this.metric();
    return metric === 'mixed' ? [panel('count', true), panel('time', false)] : [panel(metric, false)];
  });

  protected readonly chartData = computed(() => {
    const colors = this.colors();
    const indexes = Array.from({ length: this.length() }, (_, index) => index);
    const point = (data: TimeseriesResponse | undefined, index: number, metric: ChartMetric) => {
      if (!data?.periods[index]) return null;
      const value = sumOf(data, index, metric);
      return metric === 'time' ? Math.round((value / HOUR_MS) * 100) / 100 : value;
    };
    const series = (data: TimeseriesResponse | undefined, metric: ChartMetric) => indexes.map((index) => point(data, index, metric));
    const labels = this.labels();
    if (!this.mixed()) {
      const metric = this.metric() as ChartMetric;
      return {
        labels,
        datasets: [
          { type: 'line', label: $localize`Période choisie`, data: series(this.current(), metric), borderColor: colors.current, backgroundColor: colors.current, borderWidth: 2, pointRadius: 4, tension: 0.25 },
          { type: 'line', label: $localize`Période de référence`, data: series(this.previous(), metric), borderColor: colors.previous, backgroundColor: colors.previous, borderWidth: 2, borderDash: [6, 4], pointRadius: 4, tension: 0.25 },
        ],
      };
    }
    const bar = { type: 'bar', borderRadius: 4, maxBarThickness: 24, yAxisID: 'y', order: 2 };
    const line = { type: 'line', borderColor: colors.line, backgroundColor: colors.line, borderWidth: 2, pointRadius: 3, tension: 0.35, yAxisID: 'y2', order: 1 };
    return {
      labels,
      datasets: [
        { ...bar, label: $localize`Visionnages, période choisie`, data: series(this.current(), 'count'), backgroundColor: colors.current },
        { ...bar, label: $localize`Visionnages, période de référence`, data: series(this.previous(), 'count'), backgroundColor: colors.previous },
        { ...line, label: $localize`Temps, période choisie`, data: series(this.current(), 'time') },
        { ...line, label: $localize`Temps, période de référence`, data: series(this.previous(), 'time'), borderDash: [6, 4] },
      ],
    };
  });

  protected readonly chartOptions = computed(() => {
    const colors = this.colors();
    const metric = this.metric();
    const mixed = metric === 'mixed';
    const current = this.current();
    const previous = this.previous();
    const hours = (value: number | string) => `${value} h`;
    return {
      maintainAspectRatio: false,
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        // Les deux périodes ont leur légende dans le sous-titre de la carte (avec leurs dates) ; celle du
        // graphique ne reste qu'en « Mélangé », pour distinguer barres et courbes.
        legend: { display: mixed, position: 'bottom', labels: { color: colors.text, usePointStyle: true } },
        tooltip: {
          callbacks: {
            title: () => '',
            label: (context: { dataset: { label?: string; yAxisID?: string }; datasetIndex: number; dataIndex: number; parsed: { y: number } }) => {
              const time = mixed ? context.dataset.yAxisID === 'y2' : metric === 'time';
              const value = time ? formatDuration(context.parsed.y * HOUR_MS) : context.parsed.y.toLocaleString(activeLocale());
              const data = (mixed ? context.datasetIndex % 2 : context.datasetIndex) === 0 ? current : previous;
              const key = data?.periods[context.dataIndex];
              const period = key && data ? periodLongLabel(key, data.granularity) : '';
              const what = mixed ? (time ? $localize`Temps, ${period}:period:` : $localize`Visionnages, ${period}:period:`) : period;
              return period ? labelled(what, value) : value;
            },
          },
        },
      },
      scales: {
        x: { ticks: { color: colors.text, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: {
          beginAtZero: true,
          ticks: { color: colors.text, precision: metric === 'time' ? undefined : 0, callback: (value: number | string) => (metric === 'time' ? hours(value) : `${value}`) },
          grid: { color: colors.grid },
          ...(mixed ? { title: { display: true, text: $localize`Visionnages`, color: colors.text } } : {}),
        },
        ...(mixed
          ? { y2: { position: 'right', beginAtZero: true, ticks: { color: colors.text, callback: hours }, grid: { display: false }, title: { display: true, text: $localize`Temps`, color: colors.text } } }
          : {}),
      },
    };
  });
}
