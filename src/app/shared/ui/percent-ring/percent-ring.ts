import { Component, computed, input } from '@angular/core';
import { PercentLabelPipe } from '../../pipes/format.pipes';

/** Circonférence de l'anneau (rayon 26 dans une zone de 64 × 64). */
const RING_LENGTH = 2 * Math.PI * 26;

/**
 * Anneau d'un pourcentage, avec sa valeur au centre (bandeaux de chiffres clés). SVG maison : `p-knob`
 * d'Optimus est un curseur de saisie (`role="slider"`), pas un affichage.
 */
@Component({
  selector: 'app-percent-ring',
  imports: [PercentLabelPipe],
  templateUrl: './percent-ring.html',
  styleUrl: './percent-ring.css',
})
export class PercentRing {
  /** De 0 à 100. */
  readonly percent = input.required<number>();
  /** Phrase lue par les lecteurs d'écran (« 43 % des visionnages terminés »). */
  readonly label = input.required<string>();

  protected readonly dash = computed(() => `${(this.percent() / 100) * RING_LENGTH} ${RING_LENGTH}`);
}
