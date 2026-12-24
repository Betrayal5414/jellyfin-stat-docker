import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { UIChart } from '@openng/optimus-ui/chart';
import { MeterGroup } from '@openng/optimus-ui/metergroup';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { UNKNOWN_GREY } from '../../../core/theme/chart-palettes';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ShareEntry } from '../../../interfaces/share-entry';
import { formatDuration } from '../../pipes/format';
import { activeLocale } from '../../../core/i18n/active-language';
import { PercentLabelPipe } from '../../pipes/format.pipes';

/**
 * Répartition d'un tout, part arrondie au plus proche. Deux présentations (Paramètres → Apparence) :
 * - `stacked` : une barre p-metergroup découpée en parts qui font 100 %, puis une légende (couleur,
 *   nom, détail, part). Couleurs : celle imposée par l'entrée, sinon la palette des graphiques dans
 *   l'ordre (ou le dégradé de l'accent étalé sur ces entrées), jamais réutilisée ; gris pour une entrée
 *   inconnue (voir `shareEntries`, qui regroupe au-delà de six entrées) ;
 * - `filled` : une barre pleine par entrée, teintée de la couleur d'accentuation (gris pour
 *   l'inconnu), avec le nom et le détail écrits dedans et la part à droite ;
 * - `ring` (18/12/2026) : un anneau `p-chart` (doughnut, sans info-bulle ni légende de Chart.js), le
 *   total au centre, puis la même légende que la barre empilée ;
 * - `thin` (18/12/2026) : par entrée, la part en gras et le nom, le détail à droite, un trait fin de
 *   la couleur de l'entrée dessous.
 * Les barres sont décoratives (aria-hidden) : le texte porte les valeurs.
 */
@Component({
  selector: 'app-share-list',
  imports: [PercentLabelPipe, NgTemplateOutlet, MeterGroup, Skeleton, UIChart],
  templateUrl: './share-list.html',
  styleUrl: './share-list.css',
})
export class ShareList {
  private readonly theme = inject(ThemeService);

  readonly entries = input<readonly ShareEntry[]>([]);
  readonly loading = input(false);
  readonly emptyMessage = input($localize`Aucune donnée sur cette période.`);

  /** Présentation choisie dans Paramètres → Apparence. */
  protected readonly style = this.theme.shareStyle;

  /** Barre sans fond (les parts font 100 %), parts séparées par un filet de 2 px. */
  protected readonly meterTokens = { meters: { size: '0.75rem', background: 'transparent' } };
  protected readonly meterPt = { meters: { class: 'gap-0.5' } };

  protected readonly shares = computed(() => {
    const total = this.entries().reduce((sum, entry) => sum + entry.value, 0);
    const groups = this.theme.chartColors().groups(this.entries().filter((entry) => !entry.color && !entry.unknown).length);
    const grey = UNKNOWN_GREY[this.theme.isDark() ? 'dark' : 'light'];
    let next = 0;
    return this.entries().map((entry) => {
      const exact = total > 0 ? (entry.value / total) * 100 : 0;
      const color = entry.color ?? (entry.unknown || next >= groups.length ? grey : groups[next++]!);
      return { ...entry, exact, percent: Math.round(exact), color };
    });
  });

  /** Parts de la barre (une part trop petite pour être vue reste dans la légende). */
  protected readonly meters = computed(() =>
    this.shares()
      .filter((share) => share.exact >= 0.5)
      .map((share) => ({ label: share.label, value: share.exact, color: share.color })),
  );

  /** Anneau : parts visibles seulement (comme la barre), séparées par un filet de 2 px. */
  protected readonly ringData = computed(() => {
    const meters = this.meters();
    return {
      labels: meters.map((meter) => meter.label),
      datasets: [{ data: meters.map((meter) => meter.value), backgroundColor: meters.map((meter) => meter.color), borderWidth: 0, spacing: 2 }],
    };
  });

  protected readonly ringOptions = {
    cutout: '72%',
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    events: [],
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
  };

  /** Total au centre de l'anneau : durée en mesure « Temps », nombre sinon. */
  protected readonly total = computed(() => {
    const total = this.entries().reduce((sum, entry) => sum + entry.value, 0);
    return this.theme.shareMeasure() === 'time' ? formatDuration(total) : total.toLocaleString(activeLocale());
  });

  /** Aucune donnée : pas d'entrée, ou des entrées toutes à zéro (jours sans visionnage). */
  protected readonly empty = computed(() => this.entries().every((entry) => entry.value === 0));
}
