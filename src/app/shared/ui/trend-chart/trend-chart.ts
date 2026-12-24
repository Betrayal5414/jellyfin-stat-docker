import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';
import { Component, computed, inject, input, signal } from '@angular/core';
import type { StatsCountDto, TimeseriesResponse } from '@contracts';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { UIChart } from '@openng/optimus-ui/chart';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { TableModule } from '@openng/optimus-ui/table';
import { periodLabel, periodLongLabel, periodRangeLabel, periodTouchLabel } from '../../../core/api/stats-query';
import { phoneLayout } from '../../../core/responsive/media-query';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ChartMetric } from '../../../interfaces/chart-metric';
import type { ChartPanel } from '../../../interfaces/chart-panel';
import type { TrendMeasure } from '../../../interfaces/trend-measure';
import { effectiveShape, isStackedShape, shapeDataset } from '../../../core/theme/chart-shapes';
import { formatDuration, labelled } from '../../pipes/format';
import { PhoneChart } from '../phone-chart/phone-chart';
import { totalTimePanel } from '../phone-chart/total-time-panel';

const HOUR_MS = 3_600_000;
/** Groupes affichés au plus ; au-delà, les 5 premiers et « Autres » (dans la 6ᵉ couleur de la palette). */
export const MAX_GROUPS = 6;

/**
 * Couleurs des groupes : palette du thème (ThemeService.chartColors), dans l'ordre ; « Autres » prend la
 * couleur suivante (la 6ᵉ). Les médias « Autres » (ni film ni épisode) restent en gris. Légende et
 * tableau toujours disponibles.
 */
const FIXED = {
  light: { other: '#71717a', text: '#64748b', grid: '#e2e8f0' },
  dark: { other: '#a1a1aa', text: '#a1a1aa', grid: 'rgba(255, 255, 255, 0.08)' },
} as const;
const MEDIA_LABELS: Record<string, string> = { Movie: $localize`Films`, Episode: $localize`Séries`, Other: $localize`Autres médias` };
/** Films, puis séries, puis autres médias : toujours dans cet ordre (films en bas de la pile, en tête de légende). */
const MEDIA_ORDER: Record<string, number> = { Movie: 0, Episode: 1, Other: 2 };

export interface TrendSerie {
  key: string;
  label: string;
  values: StatsCountDto[];
}

const metricOf = (value: StatsCountDto, metric: ChartMetric) => (metric === 'time' ? value.totalPlayMs : value.watchCount);
const total = (values: readonly StatsCountDto[], metric: ChartMetric) => values.reduce((sum, value) => sum + metricOf(value, metric), 0);

/**
 * Séries à dessiner : triées par la mesure choisie (la plus grande en premier), sauf films et séries,
 * toujours dans cet ordre ; au-delà de `max`, les premières et « Autres ». Les groupes vides sur toute
 * la période sont retirés.
 */
export function trendSeries(data: TimeseriesResponse | undefined, metric: ChartMetric, max = MAX_GROUPS): TrendSerie[] {
  if (!data) return [];
  const series = data.series
    .map((serie) => ({ key: serie.key ?? 'unknown', label: data.groupBy === 'mediaType' ? (MEDIA_LABELS[serie.key ?? 'Other'] ?? serie.label) : serie.label, values: serie.values }))
    .filter((serie) => data.groupBy === 'none' || total(serie.values, metric) > 0)
    .sort((a, b) =>
      data.groupBy === 'mediaType'
        ? (MEDIA_ORDER[a.key] ?? 3) - (MEDIA_ORDER[b.key] ?? 3)
        : total(b.values, metric) - total(a.values, metric) || a.label.localeCompare(b.label, activeLocale()),
    );
  if (series.length <= max) return series;
  const kept = series.slice(0, max - 1);
  const rest = series.slice(max - 1);
  const others = data.periods.map((_, index) =>
    rest.reduce((sum, serie) => ({ watchCount: sum.watchCount + (serie.values[index]?.watchCount ?? 0), totalPlayMs: sum.totalPlayMs + (serie.values[index]?.totalPlayMs ?? 0) }), { watchCount: 0, totalPlayMs: 0 }),
  );
  return [...kept, { key: 'other', label: $localize`Autres (${rest.length}:count:)`, values: others }];
}

/**
 * Évolution dans le temps : barres empilées, une couleur par groupe (total, films/épisodes,
 * bibliothèque, utilisateur), en temps ou en visionnages. En « Mélangé » (comme le graphique
 * d'activité du tableau de bord) : visionnages en barres et courbe du temps total sur un second axe.
 * Sur téléphone (`phone-chart`), ces deux mesures ont chacune leur graphique, l'un sous l'autre.
 * Légende toujours présente ; le tableau des données peut être affiché (et l'est toujours pour les
 * lecteurs d'écran).
 */
@Component({
  selector: 'app-trend-chart',
  imports: [ButtonDirective, ButtonIcon, ButtonLabel, UIChart, Skeleton, TableModule, PhoneChart],
  templateUrl: './trend-chart.html',
  styleUrl: './trend-chart.css',
})
export class TrendChart {
  readonly data = input<TimeseriesResponse | undefined>();
  readonly metric = input<TrendMeasure>('time');
  readonly loading = input(false);
  /** Identifiant du tableau (unique dans la page). */
  readonly tableId = input('tableau-evolution');
  /** Nom du regroupement, quand plusieurs graphiques se suivent : il distingue leurs tableaux. */
  readonly title = input('');
  protected readonly tableLabel = computed(() =>
    this.title() ? $localize`${this.unitLabel()}:unit: par période, ${this.title()}:title:` : $localize`${this.unitLabel()}:unit: par période`,
  );
  private readonly theme = inject(ThemeService);
  protected readonly phone = phoneLayout();

  protected readonly showTable = signal(false);
  protected readonly tableToggleLabel = computed(() => (this.showTable() ? $localize`Masquer le tableau` : $localize`Voir les données en tableau`));
  protected readonly mixed = computed(() => this.metric() === 'mixed');
  /** Forme dessinée : celle de Paramètres → Apparence, sauf en « Mélangé » ou avec moins de 5 points (barres). */
  private readonly shape = computed(() => effectiveShape(this.theme.chartShape(), this.mixed(), this.data()?.periods.length ?? 0));
  /** Mesure des barres : les visionnages en « Mélangé ». */
  private readonly barMetric = computed<ChartMetric>(() => (this.metric() === 'time' ? 'time' : 'count'));
  protected readonly series = computed(() => trendSeries(this.data(), this.barMetric()));
  /** Temps total de chaque période, tous groupes confondus (courbe du mode « Mélangé »). */
  private readonly totalTime = computed(() => {
    const data = this.data();
    return (data?.periods ?? []).map((_, index) => (data?.series ?? []).reduce((sum, serie) => sum + (serie.values[index]?.totalPlayMs ?? 0), 0));
  });
  protected readonly hasData = computed(() => this.series().some((serie) => serie.values.some((value) => value.watchCount > 0)));
  protected readonly unitLabel = computed(() => (this.metric() === 'time' ? $localize`Temps de visionnage` : this.mixed() ? $localize`Visionnages et temps total` : $localize`Visionnages`));

  protected readonly rows = computed(() => {
    const data = this.data();
    if (!data) return [];
    const metric = this.barMetric();
    const format = (value: number) => (metric === 'time' ? formatDuration(value) : value.toLocaleString(activeLocale()));
    const times = this.totalTime();
    return data.periods.map((period, index) => {
      const values = this.series().map((serie) => metricOf(serie.values[index] ?? { watchCount: 0, totalPlayMs: 0 }, metric));
      return {
        period: periodLongLabel(period, data.granularity),
        values: values.map(format),
        total: format(values.reduce((a, b) => a + b, 0)),
        time: formatDuration(times[index] ?? 0),
      };
    });
  });

  protected readonly summary = computed(() => {
    const metric = this.barMetric();
    const sum = this.series().reduce((acc, serie) => acc + total(serie.values, metric), 0);
    const value = metric === 'time' ? formatDuration(sum) : sum.toLocaleString(activeLocale());
    const time = this.mixed() ? `, ${formatDuration(this.totalTime().reduce((a, b) => a + b, 0))}` : '';
    const what = this.mixed() ? $localize`visionnages par période, avec une courbe du temps total` : $localize`${this.unitLabel().toLocaleLowerCase(activeLocale())}:unit: par période`;
    const groups = countLabel(this.series().length, { one: $localize`groupe`, other: $localize`groupes` });
    return $localize`Graphique en barres empilées : ${what}:what:, ${groups}:groups:. Total : ${value}:value:${time}:time:. Le tableau des données suit.`;
  });

  private colors() {
    const dark = this.theme.isDark();
    // Films (et « Tout ») dans la couleur d'accentuation, épisodes en bleu ciel : voir ThemeService.chartColors.
    const media = this.theme.chartColors();
    const fixed = { ...(dark ? FIXED.dark : FIXED.light), Movie: media.Movie, Episode: media.Episode, all: media.Movie, line: media.line };
    // Une couleur par groupe de la palette (« Autres » compris), dans l'ordre des séries.
    const grouped = this.series().filter((serie) => !['Movie', 'Episode', 'all', 'Other'].includes(serie.key)).length;
    const palette = media.groups(grouped);
    let next = 0;
    return {
      fixed,
      colorOf: (key: string): string => {
        if (key === 'Movie' || key === 'Episode' || key === 'all') return fixed[key];
        if (key === 'Other') return fixed.other;
        return palette[next++ % Math.max(palette.length, 1)] ?? fixed.other;
      },
    };
  }

  protected readonly labels = computed(() => (this.data()?.periods ?? []).map((period) => periodLabel(period, this.data()?.granularity ?? 'day')));
  protected readonly touchLabels = computed(() => (this.data()?.periods ?? []).map((period) => periodTouchLabel(period, this.data()?.granularity ?? 'day')));
  protected readonly rangeLabel = computed(() => {
    const data = this.data();
    return data ? periodRangeLabel(data.period) : '';
  });

  /** Téléphone : la mesure choisie, puis le temps total à part en « Mélangé ». */
  protected readonly panels = computed<ChartPanel[]>(() => {
    const metric = this.barMetric();
    const shape = this.shape();
    const { colorOf, fixed } = this.colors();
    const main: ChartPanel = {
      title: metric === 'time' ? $localize`Temps total` : $localize`Visionnages`,
      time: metric === 'time',
      stacked: isStackedShape(shape),
      bars: shape === 'bar',
      showTotal: true,
      series: this.series().map((serie, index) => {
        const color = colorOf(serie.key);
        return { label: serie.label, color, values: serie.values.map((value) => metricOf(value, metric)), dataset: shapeDataset(shape, color, index) };
      }),
    };
    return this.mixed() ? [main, totalTimePanel(this.data()?.series ?? [], fixed.line)] : [main];
  });

  protected readonly chartData = computed(() => {
    const metric = this.barMetric();
    const { colorOf, fixed } = this.colors();
    const shape = this.shape();
    const bars: Record<string, unknown>[] = this.series().map((serie, index) => ({
      ...shapeDataset(shape, colorOf(serie.key), index),
      label: serie.label,
      yAxisID: 'y',
      order: 2,
      data: serie.values.map((value) => (metric === 'time' ? Math.round((value.totalPlayMs / HOUR_MS) * 100) / 100 : value.watchCount)),
    }));
    // « Mélangé » : courbe du temps total sur l'axe de droite, comme sur le tableau de bord.
    const line = this.mixed()
      ? [
          {
            type: 'line',
            label: $localize`Temps total`,
            data: this.totalTime().map((ms) => Math.round((ms / HOUR_MS) * 100) / 100),
            borderColor: fixed.line,
            backgroundColor: fixed.line,
            borderWidth: 2,
            pointRadius: 3,
            tension: 0.35,
            yAxisID: 'y2',
            order: 1,
          },
        ]
      : [];
    return {
      labels: this.labels(),
      datasets: [...bars, ...line],
    };
  });

  protected readonly chartOptions = computed(() => {
    const { fixed } = this.colors();
    const time = this.metric() === 'time';
    const mixed = this.mixed();
    const hours = (value: number | string) => `${value} h`;
    const isTime = (axis: string | undefined) => (time && axis === 'y') || axis === 'y2';
    const shape = this.shape();
    return {
      maintainAspectRatio: false,
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: fixed.text, usePointStyle: true } },
        tooltip: {
          callbacks: {
            label: (context: { dataset: { label?: string; yAxisID?: string }; parsed: { y: number } }) =>
              labelled(context.dataset.label ?? '', isTime(context.dataset.yAxisID) ? formatDuration(context.parsed.y * HOUR_MS) : context.parsed.y.toLocaleString(activeLocale())),
          },
        },
      },
      scales: {
        x: { stacked: shape === 'bar', offset: shape === 'bar', ticks: { color: fixed.text, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: {
          stacked: isStackedShape(shape),
          beginAtZero: true,
          ticks: { color: fixed.text, precision: time ? undefined : 0, callback: (value: number | string) => (time ? hours(value) : `${value}`) },
          grid: { color: fixed.grid },
          ...(mixed ? { title: { display: true, text: $localize`Visionnages`, color: fixed.text } } : {}),
        },
        ...(mixed
          ? {
              y2: {
                position: 'right',
                beginAtZero: true,
                ticks: { color: fixed.text, callback: hours },
                grid: { display: false },
                title: { display: true, text: $localize`Temps`, color: fixed.text },
              },
            }
          : {}),
      },
    };
  });
}
