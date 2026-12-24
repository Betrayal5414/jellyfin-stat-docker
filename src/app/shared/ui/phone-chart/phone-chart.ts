import { activeLocale } from '../../../core/i18n/active-language';
import { Component, computed, effect, inject, input, linkedSignal, untracked, viewChildren } from '@angular/core';
import { UIChart } from '@openng/optimus-ui/chart';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ChartPanel } from '../../../interfaces/chart-panel';
import { formatDuration } from '../../pipes/format';

const HOUR_MS = 3_600_000;
const COLORS = {
  light: { text: '#64748b', grid: '#e2e8f0', selection: 'rgba(15, 23, 42, 0.1)' },
  dark: { text: '#a1a1aa', grid: 'rgba(255, 255, 255, 0.08)', selection: 'rgba(255, 255, 255, 0.14)' },
} as const;
/** Largeur réservée aux graduations, commune à tous les panneaux : leurs périodes restent alignées. */
const AXIS_WIDTH = 44;

/** Ce que l'on utilise d'un graphique Chart.js (chargé par p-chart, qui n'en donne pas le type). */
interface DrawnChart {
  ctx: CanvasRenderingContext2D;
  chartArea: { top: number; width: number; height: number };
  scales: Record<string, { getPixelForValue(index: number): number }>;
}

const sum = (values: readonly (number | null)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);

/**
 * Graphiques sur téléphone : un par mesure, l'un sous l'autre, chacun sur toute la largeur avec un seul
 * axe. Remplace les deux axes du mode « Mélangé », illisibles sur un petit écran. Toucher une barre écrit
 * ses valeurs au-dessus des graphiques, à la place des totaux (une info-bulle serait sous le doigt) ; la
 * toucher à nouveau revient aux totaux. Le tableau pour lecteurs d'écran reste à la charge du parent.
 */
@Component({
  selector: 'app-phone-chart',
  imports: [UIChart],
  templateUrl: './phone-chart.html',
  styleUrl: './phone-chart.css',
})
export class PhoneChart {
  readonly panels = input.required<ChartPanel[]>();
  /** Libellés courts des périodes, sous les graphiques. */
  readonly labels = input.required<string[]>();
  /** Libellés complets, pour la barre touchée. */
  readonly longLabels = input.required<string[]>();
  /** Toute la période, affichée tant qu'aucune barre n'est touchée. */
  readonly rangeLabel = input.required<string>();
  /** Résumé pour les lecteurs d'écran. */
  readonly summary = input('');

  protected chartLabel(title: string): string {
    return $localize`${title}:title: par période. ${this.summary()}:summary:`;
  }
  private readonly theme = inject(ThemeService);
  private readonly drawn = viewChildren(UIChart);

  /** Rang de la barre touchée ; oublié quand les données changent. */
  private readonly selected = linkedSignal<ChartPanel[], number | null>({ source: this.panels, computation: () => null });
  protected readonly heading = computed(() => {
    const index = this.selected();
    return index === null ? this.rangeLabel() : (this.longLabels()[index] ?? this.rangeLabel());
  });

  /** Dessin de chaque panneau ; ne dépend pas de la barre touchée, sinon chaque toucher le recréerait. */
  private readonly drawings = computed(() => {
    const colors = this.theme.isDark() ? COLORS.dark : COLORS.light;
    const panels = this.panels();
    // Une barre occupe une case, un point est posé sur un trait : dès qu'il y a des barres, tous en cases.
    const offset = panels.some((panel) => panel.bars);
    return panels.map((panel) => ({
      data: {
        labels: this.labels(),
        datasets: panel.series.map((serie) => ({
          ...serie.dataset,
          label: serie.label,
          data: serie.values.map((value) => (panel.time && value !== null ? value / HOUR_MS : value)),
        })),
      },
      options: {
        maintainAspectRatio: false,
        responsive: true,
        interaction: { mode: 'index', intersect: false },
        onClick: (_event: unknown, elements: { index: number }[]) => this.touch(elements[0]?.index),
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: {
            offset,
            stacked: panel.bars && panel.stacked,
            ticks: { color: colors.text, maxRotation: 0, autoSkip: true, autoSkipPadding: 12 },
            grid: { display: false },
          },
          y: {
            stacked: panel.stacked,
            beginAtZero: true,
            ticks: {
              color: colors.text,
              maxTicksLimit: 5,
              precision: panel.time ? undefined : 0,
              callback: (value: number | string) => (panel.time ? `${value} h` : Number(value).toLocaleString(activeLocale())),
            },
            grid: { color: colors.grid },
            border: { display: false },
            afterFit: (axis: { width: number }) => {
              axis.width = Math.max(axis.width, AXIS_WIDTH);
            },
          },
        },
      },
    }));
  });

  protected readonly charts = computed(() => {
    const index = this.selected();
    const panels = this.panels();
    return panels.map((panel, rank) => {
      const format = (value: number | null) => (value === null ? '—' : panel.time ? formatDuration(value) : value.toLocaleString(activeLocale()));
      const values = panel.series.map((serie) => (index === null ? sum(serie.values) : (serie.values[index] ?? null)));
      return {
        ...this.drawings()[rank]!,
        title: panel.title,
        height: panels.length === 1 ? '15rem' : rank === 0 ? '11rem' : '9rem',
        total: panel.showTotal ? format(sum(values)) : null,
        // Une seule série, déjà comptée par le total : le titre suffit.
        legend:
          panel.showTotal && panel.series.length === 1
            ? []
            : panel.series.map((serie, i) => ({ label: serie.label, color: serie.color, value: format(values[i] ?? null) })),
      };
    });
  });

  /** Bande derrière la barre touchée, dans tous les panneaux. */
  protected readonly plugins = [
    {
      id: 'selection',
      beforeDatasetsDraw: (chart: DrawnChart) => {
        const index = untracked(this.selected);
        const axis = chart.scales['x'];
        if (index === null || !axis) return;
        const several = untracked(this.labels).length > 1;
        const width = several ? Math.abs(axis.getPixelForValue(1) - axis.getPixelForValue(0)) : chart.chartArea.width;
        chart.ctx.save();
        chart.ctx.fillStyle = (untracked(this.theme.isDark) ? COLORS.dark : COLORS.light).selection;
        chart.ctx.fillRect(axis.getPixelForValue(index) - width / 2, chart.chartArea.top, width, chart.chartArea.height);
        chart.ctx.restore();
      },
    },
  ];

  constructor() {
    // Barre touchée : graphiques redessinés sur place, sans les recréer ni rejouer leur animation.
    effect(() => {
      this.selected();
      for (const { chart } of this.drawn()) chart?.draw();
    });
  }

  private touch(index: number | undefined): void {
    if (index === undefined) return;
    this.selected.update((current) => (current === index ? null : index));
  }
}
