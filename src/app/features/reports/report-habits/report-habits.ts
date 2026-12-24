import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import type { HeatmapCellDto, HeatmapResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { apiUrl } from '../../../core/api/api';
import { reportParams } from '../../../core/api/stats-query';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ReportFilters } from '../../../interfaces/report-filters';
import type { ShareEntry } from '../../../interfaces/share-entry';
import type { ShareMeasure } from '../../../interfaces/share-measure';
import type { ShareSource } from '../../../interfaces/share-source';
import { Heatmap } from '../../../shared/ui/heatmap/heatmap';
import { shareCaption, shareEntries } from '../../../shared/ui/share-list/share-entries';
import { ShareList } from '../../../shared/ui/share-list/share-list';

const DAYS = [$localize`Lundi`, $localize`Mardi`, $localize`Mercredi`, $localize`Jeudi`, $localize`Vendredi`, $localize`Samedi`, $localize`Dimanche`];
/** Moments de la journée (heure locale du visionnage) : [libellé, première heure, dernière heure]. */
const MOMENTS: [string, number, number][] = [
  [$localize`Nuit (0 h – 6 h)`, 0, 5],
  [$localize`Matin (6 h – 12 h)`, 6, 11],
  [$localize`Après-midi (12 h – 18 h)`, 12, 17],
  [$localize`Soirée (18 h – 24 h)`, 18, 23],
];

const source = (label: string, cells: readonly HeatmapCellDto[]): ShareSource => ({
  label,
  count: cells.reduce((sum, cell) => sum + cell.watchCount, 0),
  totalPlayMs: cells.reduce((sum, cell) => sum + cell.totalPlayMs, 0),
});

/** Répartition des cases de la carte de chaleur par jour de la semaine (lundi → dimanche, dans l'ordre). */
export function byWeekday(cells: readonly HeatmapCellDto[], measure: ShareMeasure = 'time'): ShareEntry[] {
  return shareEntries(
    DAYS.map((day, index) => source(day, cells.filter((cell) => cell.dow === index + 1))),
    measure,
    'visionnage',
    { sort: false },
  );
}

/** Répartition par moment de la journée (de la nuit à la soirée, dans l'ordre). */
export function byMoment(cells: readonly HeatmapCellDto[], measure: ShareMeasure = 'time'): ShareEntry[] {
  return shareEntries(
    MOMENTS.map(([label, first, last]) => source(label, cells.filter((cell) => cell.hour >= first && cell.hour <= last))),
    measure,
    'visionnage',
    { sort: false },
  );
}

/**
 * Onglet « Habitudes » : carte de chaleur jour × heure (heure locale du visionnage), puis la part de
 * chaque jour de la semaine et de chaque moment de la journée, en temps ou en nombre de visionnages
 * (réglage de Paramètres → Apparence), calculées à partir des mêmes cases.
 */
@Component({
  selector: 'app-report-habits',
  imports: [Card, Heatmap, ShareList],
  templateUrl: './report-habits.html',
  styleUrl: './report-habits.css',
})
export class ReportHabits {
  readonly filters = input.required<ReportFilters>();

  /** Mesure des répartitions : réglage de Paramètres → Apparence. */
  private readonly measure = inject(ThemeService).shareMeasure;
  protected readonly caption = computed(() => shareCaption(this.measure(), 'visionnage'));

  protected readonly heatmap = httpResource<HeatmapResponse>(() => ({ url: apiUrl('stats/heatmap'), params: reportParams(this.filters()) }));
  private readonly cells = computed(() => (this.heatmap.hasValue() ? this.heatmap.value().cells : []));
  protected readonly weekdays = computed(() => byWeekday(this.cells(), this.measure()));
  protected readonly moments = computed(() => byMoment(this.cells(), this.measure()));
}
