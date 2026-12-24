import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { StatsTotalsDto } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import type { KeyFigure } from '../../../interfaces/key-figure';
import { formatDuration } from '../../pipes/format';
import { PercentLabelPipe } from '../../pipes/format.pipes';

/** Circonférence de l'anneau (rayon 26 dans une zone de 64 × 64). */
const RING_LENGTH = 2 * Math.PI * 26;

const count = (value: number) => value.toLocaleString(activeLocale());

/**
 * Chiffres clés d'une période dans un seul bandeau : visionnages avec l'anneau de la part terminée, puis
 * trois chiffres. Par défaut (tableau de bord, rapports, fiche bibliothèque) : temps de visionnage,
 * utilisateurs actifs et médias regardés ; une fiche peut fournir les siens par `figures`.
 * L'anneau est un SVG maison : `p-knob` d'Optimus est un curseur de saisie (`role="slider"`), pas un affichage.
 */
@Component({
  selector: 'app-key-figures',
  imports: [PercentLabelPipe, NgTemplateOutlet, Card, Skeleton],
  templateUrl: './key-figures.html',
  styleUrl: './key-figures.css',
})
export class KeyFigures {
  readonly totals = input<StatsTotalsDto | null>(null);
  readonly loading = input(false);
  /** Libellé du nombre de visionnages (« Épisodes vus » sur une série). */
  readonly watchLabel = input($localize`Visionnages`);
  /** Faux : sans carte, pour être placé dans la carte d'une fiche (sous « En bref »). */
  readonly framed = input(true);
  /** Les trois chiffres de droite, à la place de ceux par défaut. */
  readonly figures = input<KeyFigure[] | null>(null);

  /**
   * Séparateurs selon la largeur : empilés (trait au-dessus), trois colonnes sous l'anneau (trait à gauche,
   * sauf la première), une seule rangée en très grand écran (trait à gauche de chacune). Contenu centré
   * entre les traits dès qu'il y a plusieurs colonnes.
   */
  protected readonly cellClasses = ['', 'border-t sm:border-t-0 sm:border-l', 'border-t sm:border-t-0 sm:border-l pb-0'];

  protected readonly watchCount = computed(() => count(this.totals()?.watchCount ?? 0));
  protected readonly completedCount = computed(() => this.totals()?.completedCount ?? 0);
  protected readonly unfinishedCount = computed(() => Math.max(0, (this.totals()?.watchCount ?? 0) - this.completedCount()));
  protected readonly completedLabel = computed(() => countLabel(this.completedCount(), { one: $localize`terminé`, other: $localize`terminés` }));
  protected readonly unfinishedLabel = computed(() => countLabel(this.unfinishedCount(), { one: $localize`non terminé`, other: $localize`non terminés` }));

  /** Part des visionnages terminés, en pour cent arrondi (0 sans visionnage). */
  protected readonly completedPercent = computed(() => {
    const totals = this.totals();
    return totals && totals.watchCount > 0 ? Math.round((totals.completedCount / totals.watchCount) * 100) : 0;
  });
  protected readonly ringLabel = computed(() => $localize`${this.completedPercent()}:percent: % des visionnages terminés`);
  protected readonly ringDash = computed(() => `${(this.completedPercent() / 100) * RING_LENGTH} ${RING_LENGTH}`);

  /** Les trois chiffres placés à droite de l'anneau. */
  protected readonly shownFigures = computed<KeyFigure[]>(() => {
    const given = this.figures();
    if (given) return given;
    const totals = this.totals();
    return [
      { label: $localize`Temps de visionnage`, value: formatDuration(totals?.totalPlayMs ?? 0) },
      { label: $localize`Utilisateurs actifs`, value: count(totals?.userCount ?? 0) },
      { label: $localize`Médias regardés`, value: count(totals?.itemCount ?? 0), hint: $localize`Films et épisodes distincts` },
    ];
  });
}
