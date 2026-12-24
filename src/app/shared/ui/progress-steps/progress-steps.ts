import { Component, computed, input } from '@angular/core';
import { Step, StepList, Stepper } from '@openng/optimus-ui/stepper';
import type { ProgressStep } from '../../../interfaces/progress-step';

const STATE_TEXT: Record<ProgressStep['state'], string> = {
  done: $localize`terminé`,
  active: $localize`en cours`,
  failed: $localize`en échec`,
  todo: $localize`à venir`,
};

/**
 * Avancement d'un parcours en étapes, avec le stepper d'Optimus (`p-stepper`, `p-step-list`,
 * `p-step`), en affichage seul : on avance en terminant chaque étape, pas en cliquant dessus.
 * - gabarit `#content` de `p-step` (pas de bouton), coche sur les étapes terminées, croix sur une
 *   étape en échec ;
 * - le rôle `tablist` d'Optimus (onglets cliquables) est remplacé par un groupe nommé (`[pt]`) ;
 * - sur écran étroit, seul le libellé de l'étape en cours reste visible (les autres restent lus).
 */
@Component({
  selector: 'app-progress-steps',
  imports: [Step, StepList, Stepper],
  templateUrl: './progress-steps.html',
  styleUrl: './progress-steps.css',
})
export class ProgressSteps {
  /** Libellés des étapes, dans l'ordre. */
  readonly labels = input.required<readonly string[]>();
  /** Étape en cours, à partir de 0 ; au-delà de la dernière, toutes les étapes sont terminées. */
  readonly active = input.required<number>();
  /** L'étape en cours a échoué. */
  readonly failed = input(false);
  /** Nom du groupe pour les lecteurs d'écran (« Étapes de l’import »…). */
  readonly label = input.required<string>();

  protected readonly steps = computed<ProgressStep[]>(() =>
    this.labels().map((label, i) => {
      const state = i < this.active() ? 'done' : i === this.active() ? (this.failed() ? 'failed' : 'active') : 'todo';
      return { value: i + 1, label, state, stateText: STATE_TEXT[state] };
    }),
  );
  /** Étape active du stepper (la dernière une fois tout terminé). */
  protected readonly value = computed(() => Math.min(this.active(), this.labels().length - 1) + 1);
  protected readonly pt = computed(() => ({ root: { role: 'group', 'aria-label': this.label() } }));
}
