import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';
import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import type { HeatmapCellDto, HeatmapResponse } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Popover } from '@openng/optimus-ui/popover';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import type { HeatmapSlot } from '../../../interfaces/heatmap-slot';
import { formatDuration } from '../../pipes/format';

/** Jours de la semaine, du lundi (`dow` = 1) au dimanche (7). */
const DAYS = [$localize`Lundi`, $localize`Mardi`, $localize`Mercredi`, $localize`Jeudi`, $localize`Vendredi`, $localize`Samedi`, $localize`Dimanche`];
/** Jour au fil d'une phrase (« lundi, de 21 h à 22 h ») : minuscule en français, majuscule en anglais. */
const DAYS_IN_SENTENCE = [$localize`lundi`, $localize`mardi`, $localize`mercredi`, $localize`jeudi`, $localize`vendredi`, $localize`samedi`, $localize`dimanche`];
/** Tous les jours d'un nom, puisque chaque case cumule la période : « Les lundis ». */
const EVERY_DAY = [$localize`Les lundis`, $localize`Les mardis`, $localize`Les mercredis`, $localize`Les jeudis`, $localize`Les vendredis`, $localize`Les samedis`, $localize`Les dimanches`];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** Nombre de teintes au-dessus de « aucun visionnage ». */
const LEVELS = 4;
/**
 * Première heure dont l'info-bulle s'ouvre à gauche : centrée au-dessus des dernières colonnes,
 * elle déborderait de l'écran, et Optimus la replacerait alors à droite, tassée contre le bord.
 */
const TOOLTIP_LEFT_FROM_HOUR = 21;
/** Moments de la journée de la carte sur téléphone : quatre tranches de six heures. */
const DAY_PARTS = [
  { name: $localize`Nuit`, start: 0 },
  { name: $localize`Matin`, start: 6 },
  { name: $localize`Après-midi`, start: 12 },
  { name: $localize`Soirée`, start: 18 },
];
const DAY_PART_HOURS = 6;


/** Texte d'une case : « 3 visionnages, 2 h 05 au total » ou « aucun visionnage ». */
export function heatmapCellText(cell: Pick<HeatmapCellDto, 'watchCount' | 'totalPlayMs'>): string {
  if (cell.watchCount === 0) return $localize`aucun visionnage`;
  const watches = countLabel(cell.watchCount, { one: $localize`visionnage`, other: $localize`visionnages` });
  return $localize`${watches}:watches:, ${formatDuration(cell.totalPlayMs)}:duration: au total`;
}


/** Teinte d'une case (0 à 4), proportionnelle au temps de visionnage du créneau le plus chargé. */
export function heatmapLevel(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(1, Math.min(LEVELS, Math.ceil((value / max) * LEVELS)));
}

const total = (cells: readonly HeatmapCellDto[]) => ({
  watchCount: cells.reduce((sum, cell) => sum + cell.watchCount, 0),
  totalPlayMs: cells.reduce((sum, cell) => sum + cell.totalPlayMs, 0),
});

/**
 * Carte de chaleur jour × heure (heure locale de début des visionnages), en tableau HTML : chaque
 * case porte sa valeur en texte pour les lecteurs d'écran (et en info-bulle à la souris), la couleur
 * n'est qu'un renfort visuel. Aucun équivalent dans Optimus (pas de graphique « matrice »).
 *
 * Sur téléphone (moins de 640 px), les 24 heures ne tiennent pas en largeur : la carte passe à quatre
 * moments de la journée, et toucher une case ouvre une fenêtre (`p-popover`) avec ses six heures.
 */
@Component({
  selector: 'app-heatmap',
  imports: [Button, Popover, Skeleton, Tooltip],
  templateUrl: './heatmap.html',
  styleUrl: './heatmap.css',
})
export class Heatmap {
  private readonly document = inject(DOCUMENT);

  readonly data = input<HeatmapResponse | undefined>();
  readonly loading = input(false);
  /** Nom du tableau (zone défilante sur mobile). */
  readonly label = input($localize`Visionnages par jour et par heure`);
  readonly emptyMessage = input($localize`Aucun visionnage sur cette période.`);

  protected readonly hours = HOURS;
  /** Info-bulle à la largeur de son texte : la largeur maximale du thème coupait « 7 h 29 au total ». */
  protected readonly tooltipPt = { root: { style: { maxWidth: 'none' } } };
  protected readonly dayParts = DAY_PARTS.map((part) => ({ ...part, end: part.start + DAY_PART_HOURS }));
  protected readonly levels = Array.from({ length: LEVELS + 1 }, (_, level) => level);

  private readonly cells = computed(() => this.data()?.cells ?? []);
  protected readonly hasData = computed(() => this.cells().some((cell) => cell.watchCount > 0));

  /** Les 7 × 24 cases, jours vides compris. */
  private readonly week = computed(() => {
    const byKey = new Map(this.cells().map((cell) => [`${cell.dow}-${cell.hour}`, cell]));
    return DAYS.map((_, index) =>
      HOURS.map((hour) => byKey.get(`${index + 1}-${hour}`) ?? { dow: index + 1, hour, watchCount: 0, totalPlayMs: 0 }),
    );
  });

  protected readonly rows = computed(() => {
    const week = this.week();
    const max = Math.max(0, ...week.flat().map((cell) => cell.totalPlayMs));
    return week.map((hours, index) => {
      const day = DAYS[index] ?? '';
      const everyDay = EVERY_DAY[index] ?? '';
      return {
        day,
        short: day.slice(0, 3),
        cells: hours.map((cell) => {
          return {
            hour: cell.hour,
            level: heatmapLevel(cell.totalPlayMs, max),
            /** Première ligne de l'info-bulle : « Les lundis, 21 h – 22 h ». */
            slot: $localize`${everyDay}:days:, ${cell.hour}:start: h – ${cell.hour + 1}:end: h`,
            text: heatmapCellText(cell),
            tooltipPosition: cell.hour >= TOOLTIP_LEFT_FROM_HOUR ? 'left' : 'top',
          };
        }),
      };
    });
  });

  /** Carte sur téléphone : une case par jour et moment de la journée, teinte relative au créneau le plus chargé. */
  protected readonly slotRows = computed(() => {
    const parts = this.week().map((hours) => this.dayParts.map((part) => ({ part, hours: hours.slice(part.start, part.end) })));
    const max = Math.max(0, ...parts.flat().map(({ hours }) => total(hours).totalPlayMs));
    return parts.map((dayParts, index) => {
      const day = DAYS[index] ?? '';
      const everyDay = EVERY_DAY[index] ?? '';
      return {
        day,
        short: day.slice(0, 3),
        slots: dayParts.map(({ part, hours }): HeatmapSlot => {
          const sum = total(hours);
          const longest = Math.max(0, ...hours.map((cell) => cell.totalPlayMs));
          return {
            key: `${index + 1}-${part.start}`,
            title: $localize`${everyDay}:days:, ${part.name.toLocaleLowerCase(activeLocale())}:part: (${part.start}:start: h – ${part.end}:end: h)`,
            level: heatmapLevel(sum.totalPlayMs, max),
            text: heatmapCellText(sum),
            hours: hours.map((cell) => ({
              hour: cell.hour,
              text: $localize`De ${cell.hour}:start: h à ${cell.hour + 1}:end: h : ${heatmapCellText(cell)}:value:`,
              duration: cell.watchCount === 0 ? '—' : formatDuration(cell.totalPlayMs),
              share: longest > 0 ? Math.round((cell.totalPlayMs / longest) * 100) : 0,
            })),
          };
        }),
      };
    });
  });

  /** Créneau dont le détail est ouvert. */
  protected readonly selected = signal<HeatmapSlot | null>(null);
  /** Case qui a ouvert le détail : le focus y revient à la fermeture (Optimus ne le fait pas, malgré sa doc). */
  private trigger: HTMLElement | null = null;

  protected toggleSlot(event: MouseEvent, slot: HeatmapSlot, detail: Popover): void {
    const target = event.currentTarget as HTMLElement;
    if (detail.overlayVisible && this.selected()?.key === slot.key) {
      detail.hide();
      return;
    }
    this.trigger = target;
    this.selected.set(slot);
    // Ouvert sur une autre case : Optimus le ferme puis le rouvre sous la nouvelle.
    detail.toggle(event, target);
  }

  protected onDetailHide(detail: Popover): void {
    // Passage d'une case à l'autre : la fenêtre est déjà rouverte, le créneau choisi reste.
    if (detail.overlayVisible) return;
    this.selected.set(null);
    const active = this.document.activeElement;
    if (!active || active === this.document.body) this.trigger?.focus();
  }

  /** Créneau le plus regardé (temps de visionnage), en clair : « samedi, de 20 h à 21 h ». */
  protected readonly peak = computed(() => {
    const best = this.cells().reduce<HeatmapCellDto | null>((top, cell) => (cell.totalPlayMs > (top?.totalPlayMs ?? 0) ? cell : top), null);
    if (!best) return null;
    const day = DAYS_IN_SENTENCE[best.dow - 1] ?? '';
    return $localize`${day}:day:, de ${best.hour}:start: h à ${(best.hour + 1) % 24}:end: h`;
  });
}
