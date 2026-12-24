import { Component, computed, effect, input, model, output, signal, untracked } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { InputText } from '@openng/optimus-ui/inputtext';
import { THEME_NAME_MAX_LENGTH } from '../../../core/theme/ui-themes';

/**
 * Fenêtre qui demande le nom d'un thème (enregistrer les couleurs en cours, ou renommer un thème
 * enregistré). Entrée valide le nom ; un nom vide ne peut pas être validé.
 */
@Component({
  selector: 'app-theme-name-dialog',
  imports: [Button, Dialog, InputText],
  templateUrl: './theme-name-dialog.html',
  styleUrl: './theme-name-dialog.css',
})
export class ThemeNameDialog {
  readonly visible = model(false);
  readonly header = input.required<string>();
  readonly submitLabel = input($localize`Enregistrer`);
  /** Nom proposé à l'ouverture. */
  readonly initialName = input('');
  readonly saved = output<string>();

  protected readonly maxLength = THEME_NAME_MAX_LENGTH;
  protected readonly draft = signal('');
  protected readonly canSubmit = computed(() => this.draft().trim().length > 0);

  constructor() {
    // À chaque ouverture, le champ repart du nom proposé.
    effect(() => {
      if (this.visible()) this.draft.set(untracked(this.initialName));
    });
  }

  /** Bouton du pied, ou Entrée dans le champ (envoi du formulaire). */
  protected submit(event?: Event): void {
    event?.preventDefault();
    if (!this.canSubmit()) return;
    this.saved.emit(this.draft().trim());
    this.visible.set(false);
  }
}
