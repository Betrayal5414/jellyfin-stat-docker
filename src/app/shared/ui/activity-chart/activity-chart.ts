import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { TimeseriesResponse } from '@contracts';
import { UIChart } from '@openng/optimus-ui/chart';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { periodLabel, periodLongLabel, periodRangeLabel, periodTouchLabel } from '../../../core/api/stats-query';
import { effectiveShape, isStackedShape, shapeDataset } from '../../../core/theme/chart-shapes';
import { phoneLayout } from '../../../core/responsive/media-query';
import { PHONE_BUTTONS_PT } from '../../../core/responsive/phone-buttons';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ActivityMeasure } from '../../../interfaces/activity-measure';
import type { ChartPanel } from '../../../interfaces/chart-panel';
import { formatDuration, labelled } from '../../pipes/format';
import { mediaTypeRank } from '../share-list/share-entries';
import { PhoneChart } from '../phone-chart/phone-chart';
import { totalTimePanel } from '../phone-chart/total-time-panel';
import { SelectionPill } from '../selection-pill/selection-pill';

const HOUR_MS = 3_600_000;
const SERIES_LABELS: Record<string, string> = { Movie: $localize`Films`, Episode: $localize`Séries`, Other: $localize`Autres` };
/**
 * Couleurs : films dans la couleur d'accentuation, épisodes en bleu ciel, courbe du temps total en
 * orange en mode « Mélangé » (ThemeService.chartColors) ; plus claires en mode sombre.
 */
const COLORS = {
  dark: { Other: '#a1a1aa', text: '#a1a1aa', grid: 'rgba(255, 255, 255, 0.08)' },
  light: { Other: '#71717a', text: '#64748b', grid: '#e2e8f0' },
} as const;

/** Choix de la mesure, commun à tous les graphiques d'activité et mémorisé. */
export const ACTIVITY_MEASURE_KEY = 'jfs-activity-measure';
const MEASURES: readonly ActivityMeasure[] = ['time', 'plays', 'mixed'];

export function readStoredMeasure(): ActivityMeasure {
  try {
    const stored = localStorage.getItem(ACTIVITY_MEASURE_KEY);
    return MEASURES.includes(stored as ActivityMeasure) ? (stored as ActivityMeasure) : 'time';
  } catch {
    return 'time';
  }
}

const plays = (count: number) => countLabel(count, { one: $localize`visionnage`, other: $localize`visionnages` });

/**
 * Graphique d'activité par période, films et séries empilés, selon la mesure choisie :
 * - « Temps » : temps de visionnage ;
 * - « Visionnages » : nombre de visionnages ;
 * - « Mélangé » : visionnages en barres (axe de gauche) et temps total en courbe (axe de droite).
 * Sur téléphone (`phone-chart`), « Mélangé » devient deux graphiques l'un sous l'autre.
 * Les données sont aussi présentes dans un tableau réservé aux lecteurs d'écran.
 * Sur grand écran, le choix de la mesure se place en haut à droite de la carte qui contient le
 * graphique : cette carte doit être positionnée (classe `relative`).
 */
@Component({
  selector: 'app-activity-chart',
  imports: [FormsModule, UIChart, SelectButton, SelectionPill, Skeleton, PhoneChart],
  templateUrl: './activity-chart.html',
  styleUrl: './activity-chart.css',
})
export class ActivityChart {
  readonly data = input<TimeseriesResponse | undefined>();
  readonly loading = input(false);
  private readonly theme = inject(ThemeService);
  protected readonly phone = phoneLayout();
  protected readonly phoneButtons = PHONE_BUTTONS_PT;

  protected readonly measure = signal<ActivityMeasure>(readStoredMeasure());
  protected readonly measureOptions: { label: string; value: ActivityMeasure }[] = [
    { label: $localize`Temps`, value: 'time' },
    { label: $localize`Visionnages`, value: 'plays' },
    { label: $localize`Mélangé`, value: 'mixed' },
  ];

  protected readonly series = computed(() =>
    (this.data()?.series ?? [])
      .map((serie) => ({ key: serie.key ?? 'Other', label: SERIES_LABELS[serie.key ?? 'Other'] ?? serie.label, values: serie.values }))
      // Films, puis séries, puis autres : toujours dans cet ordre (films en bas de la pile, en tête de légende).
      .sort((a, b) => mediaTypeRank(a.key) - mediaTypeRank(b.key)),
  );
  protected readonly hasData = computed(() => this.series().some((serie) => serie.values.some((value) => value.watchCount > 0)));

  /** Tableau pour les lecteurs d'écran : visionnages et temps de chaque série, quelle que soit la mesure. */
  protected readonly rows = computed(() => {
    const data = this.data();
    if (!data) return [];
    return data.periods.map((period, index) => ({
      period: periodLongLabel(period, data.granularity),
      values: this.series().map((serie) => {
        const value = serie.values[index];
        return `${plays(value?.watchCount ?? 0)}, ${formatDuration(value?.totalPlayMs ?? 0)}`;
      }),
    }));
  });

  protected readonly summary = computed(() => {
    const series = this.series();
    const time = formatDuration(series.reduce((sum, serie) => sum + serie.values.reduce((s, value) => s + value.totalPlayMs, 0), 0));
    const count = plays(series.reduce((sum, serie) => sum + serie.values.reduce((s, value) => s + value.watchCount, 0), 0));
    const what = {
      time: $localize`du temps de visionnage`,
      plays: $localize`du nombre de visionnages`,
      mixed: $localize`du nombre de visionnages, avec une courbe du temps total`,
    }[this.measure()];
    return $localize`Graphique en barres ${what}:what: par période, films et séries empilés. Total : ${count}:count:, ${time}:time:. Détail dans le tableau qui suit.`;
  });

  /** Forme dessinée : celle de Paramètres → Apparence, sauf en « Mélangé » ou avec moins de 5 points (barres). */
  private readonly shape = computed(() => effectiveShape(this.theme.chartShape(), this.measure() === 'mixed', this.data()?.periods.length ?? 0));

  private readonly colors = computed(() => ({ ...(this.theme.isDark() ? COLORS.dark : COLORS.light), ...this.theme.chartColors() }));
  private colorOf(key: string): string {
    const colors = this.colors();
    return colors[key as 'Movie' | 'Episode' | 'Other'] ?? colors.Other;
  }

  protected readonly labels = computed(() => (this.data()?.periods ?? []).map((period) => periodLabel(period, this.data()?.granularity ?? 'day')));
  protected readonly touchLabels = computed(() => (this.data()?.periods ?? []).map((period) => periodTouchLabel(period, this.data()?.granularity ?? 'day')));
  protected readonly rangeLabel = computed(() => {
    const data = this.data();
    return data ? periodRangeLabel(data.period) : '';
  });

  /** Téléphone : la mesure choisie, puis le temps total à part en « Mélangé ». */
  protected readonly panels = computed<ChartPanel[]>(() => {
    const time = this.measure() === 'time';
    const shape = this.shape();
    const main: ChartPanel = {
      title: time ? $localize`Temps total` : $localize`Visionnages`,
      time,
      stacked: isStackedShape(shape),
      bars: shape === 'bar',
      showTotal: true,
      series: this.series().map((serie, index) => {
        const color = this.colorOf(serie.key);
        return { label: serie.label, color, values: serie.values.map((value) => (time ? value.totalPlayMs : value.watchCount)), dataset: shapeDataset(shape, color, index) };
      }),
    };
    return this.measure() === 'mixed' ? [main, totalTimePanel(this.series(), this.colors().line)] : [main];
  });

  protected readonly chartData = computed(() => {
    const data = this.data();
    const colors = this.colors();
    const measure = this.measure();
    const series = this.series();
    const shape = this.shape();
    const bars = series.map((serie, index) => ({
      ...shapeDataset(shape, this.colorOf(serie.key), index),
      label: serie.label,
      data: serie.values.map((value) => (measure === 'time' ? Math.round((value.totalPlayMs / HOUR_MS) * 100) / 100 : value.watchCount)),
      yAxisID: 'y',
      order: 2,
    }));
    const datasets: Record<string, unknown>[] = [...bars];
    if (measure === 'mixed') {
      const periods = data?.periods ?? [];
      datasets.push({
        type: 'line',
        label: $localize`Temps total`,
        data: periods.map((_, index) => Math.round((series.reduce((sum, serie) => sum + (serie.values[index]?.totalPlayMs ?? 0), 0) / HOUR_MS) * 100) / 100),
        borderColor: colors.line,
        backgroundColor: colors.line,
        borderWidth: 2,
        pointRadius: 3,
        tension: 0.35,
        yAxisID: 'y2',
        order: 1,
      });
    }
    return { labels: this.labels(), datasets };
  });

  protected readonly chartOptions = computed(() => {
    const colors = this.colors();
    const measure = this.measure();
    const hours = (value: number | string) => `${value} h`;
    const count = (value: number | string) => Number(value).toLocaleString(activeLocale());
    const isTime = (axis: string | undefined) => (measure === 'time' && axis === 'y') || axis === 'y2';
    const shape = this.shape();
    const scales: Record<string, unknown> = {
      x: { stacked: shape === 'bar', offset: shape === 'bar', ticks: { color: colors.text, maxRotation: 0, autoSkip: true }, grid: { display: false } },
      y: {
        stacked: isStackedShape(shape),
        beginAtZero: true,
        ticks: { color: colors.text, precision: 0, callback: measure === 'time' ? hours : count },
        grid: { color: colors.grid },
        ...(measure === 'mixed' ? { title: { display: true, text: $localize`Visionnages`, color: colors.text } } : {}),
      },
    };
    if (measure === 'mixed') {
      scales['y2'] = {
        position: 'right',
        beginAtZero: true,
        ticks: { color: colors.text, callback: hours },
        grid: { display: false },
        title: { display: true, text: $localize`Temps`, color: colors.text },
      };
    }
    return {
      maintainAspectRatio: false,
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: colors.text, usePointStyle: true } },
        tooltip: {
          callbacks: {
            label: (context: { dataset: { label?: string; yAxisID?: string }; parsed: { y: number } }) =>
              labelled(context.dataset.label ?? '', isTime(context.dataset.yAxisID) ? formatDuration(context.parsed.y * HOUR_MS) : plays(context.parsed.y)),
          },
        },
      },
      scales,
    };
  });

  protected setMeasure(value: ActivityMeasure | null): void {
    if (!value) return;
    this.measure.set(value);
    try {
      localStorage.setItem(ACTIVITY_MEASURE_KEY, value);
    } catch {
      // Stockage indisponible : le choix vaut pour la page en cours.
    }
  }
}
