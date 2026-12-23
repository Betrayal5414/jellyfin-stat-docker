import { Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Button } from '@openng/optimus-ui/button';
import { Checkbox } from '@openng/optimus-ui/checkbox';
import { Message } from '@openng/optimus-ui/message';
import { RecoveryPhrase } from '../../../shared/ui/recovery-phrase/recovery-phrase';

/**
 * Étape 2 de l'assistant : la phrase de secours reçue à la création du compte, montrée une seule
 * fois. On continue en cochant « J'ai noté ma phrase de secours » (une nouvelle phrase reste
 * possible ensuite dans Paramètres → Compte).
 */
@Component({
  selector: 'app-setup-recovery-phrase',
  imports: [FormsModule, Button, Checkbox, Message, RecoveryPhrase],
  templateUrl: './setup-recovery-phrase.html',
  styleUrl: './setup-recovery-phrase.css',
})
export class SetupRecoveryPhrase {
  readonly words = input.required<readonly string[]>();
  /** Phrase notée : l'assistant passe à l'étape suivante. */
  readonly done = output<void>();

  protected readonly noted = signal(false);
}
