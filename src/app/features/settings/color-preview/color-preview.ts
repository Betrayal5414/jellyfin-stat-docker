import { Component, computed, inject } from '@angular/core';
import { UIChart } from '@openng/optimus-ui/chart';
import { effectiveShape, isStackedShape, shapeDataset } from '../../../core/theme/chart-shapes';
import { ThemeService } from '../../../core/theme/theme.service';
import { countLabel } from '../../../core/i18n/plural';

const POINTS = 8;
/** Valeur d'exemple du groupe `group` au point `point`, pour un graphique à `count` groupes (déterministe). */
const sample = (group: number, point: number, count: number) => 2 + ((group * 7 + point * 5 + count * 3 + group * point) % 6) + (group === 0 ? 3 : 0);

/**
 * Aperçu des couleurs des graphiques (Paramètres → Apparence) : six petits graphiques de 1 à 6 couleurs,
 * comme dans l'application. Une série seule prend l'accent ; deux séries, films et séries ; de 3 à 6
 * groupes, la palette dans l'ordre (ou le dégradé). Forme choisie dans « Graphiques ». Données d'exemple.
 */
const COLOR_FORMS = { one: $localize`couleur`, other: $localize`couleurs` };

@Component({
  selector: 'app-color-preview',
  imports: [UIChart],
  templateUrl: './color-preview.html',
  styleUrl: './color-preview.css',
})
export class ColorPreview {
  private readonly theme = inject(ThemeService);

  private readonly options = computed(() => {
    const stacked = isStackedShape(effectiveShape(this.theme.chartShape(), false, POINTS));
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      events: [],
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: { x: { display: false, stacked }, y: { display: false, stacked, beginAtZero: true } },
    };
  });

  protected readonly charts = computed(() => {
    const colors = this.theme.chartColors();
    const shape = effectiveShape(this.theme.chartShape(), false, POINTS);
    const options = this.options();
    return [1, 2, 3, 4, 5, 6].map((count) => {
      const palette = count === 1 ? [colors.Movie] : count === 2 ? [colors.Movie, colors.Episode] : colors.groups(count);
      return {
        count,
        title: countLabel(count, COLOR_FORMS),
        label: $localize`Exemple de graphique à ${countLabel(count, COLOR_FORMS)}:colors:`,
        options,
        data: {
          labels: Array.from({ length: POINTS }, (_, point) => String(point + 1)),
          datasets: palette.map((color, group) => ({ ...shapeDataset(shape, color, group), data: Array.from({ length: POINTS }, (_, point) => sample(group, point, count)) })),
        },
      };
    });
  });
}
