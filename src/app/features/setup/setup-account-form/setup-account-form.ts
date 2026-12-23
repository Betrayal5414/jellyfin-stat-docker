import { Component, inject, output, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength, minLength, pattern, required, validate } from '@angular/forms/signals';
import { Button } from '@openng/optimus-ui/button';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { apiErrorCode, apiErrorMessage } from '../../../core/api/api';
import { PASSWORD_MIN_LENGTH, USERNAME_MAX_LENGTH, USERNAME_PATTERN } from '../../../core/auth/account-policy';
import { SetupState } from '../../../core/setup/setup-state';
import { FloatLabel } from '@openng/optimus-ui/floatlabel';

type AccountField = 'setupCode' | 'username' | 'password' | 'confirmation';

/** Message à afficher pour un échec de création du compte. */
export function accountErrorMessage(error: unknown): string {
  switch (apiErrorCode(error)) {
    case 'SETUP_CODE_INVALID':
      return 'Code de configuration incorrect. Recopiez celui des journaux du backend : il change à chaque démarrage.';
    case 'SETUP_ALREADY_DONE':
      return 'Le compte existe déjà. Rechargez la page pour vous connecter.';
    default:
      return apiErrorMessage(error);
  }
}

/**
 * Étape 1 de l'assistant : code de configuration (lu dans les journaux du backend), nom du compte,
 * mot de passe et confirmation. Le serveur ouvre une session dès la création.
 */
@Component({
  selector: 'app-setup-account-form',
  imports: [FormRoot, FormField, Button, InputText, Message, FloatLabel],
  templateUrl: './setup-account-form.html',
  styleUrl: './setup-account-form.css',
})
export class SetupAccountForm {
  private readonly setup = inject(SetupState);

  /** Compte créé et session ouverte. */
  readonly created = output<void>();

  protected readonly passwordMinLength = PASSWORD_MIN_LENGTH;
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);

  private readonly model = signal({ setupCode: '', username: '', password: '', confirmation: '' });
  /** Champs signalés seulement une fois quittés (même règle que la page de connexion). */
  protected readonly accountForm = form(
    this.model,
    (path) => {
      required(path.setupCode, { when: ({ state }) => state.touched() });
      maxLength(path.setupCode, 64);
      required(path.username, { when: ({ state }) => state.touched() });
      maxLength(path.username, USERNAME_MAX_LENGTH);
      pattern(path.username, USERNAME_PATTERN);
      required(path.password, { when: ({ state }) => state.touched() });
      minLength(path.password, PASSWORD_MIN_LENGTH);
      maxLength(path.password, 1024);
      required(path.confirmation, { when: ({ state }) => state.touched() });
      validate(path.confirmation, ({ value, valueOf }) =>
        value() !== '' && value() !== valueOf(path.password) ? { kind: 'mismatch' } : null,
      );
    },
    { submission: { action: () => this.submit() } },
  );

  protected showError(field: AccountField): boolean {
    const state = this.accountForm[field]();
    return state.touched() && state.invalid();
  }

  private async submit(): Promise<void> {
    this.serverError.set(null);
    this.submitting.set(true);
    try {
      const { setupCode, username, password } = this.model();
      await this.setup.createAccount({ setupCode: setupCode.trim(), username: username.trim(), password });
      this.created.emit();
    } catch (error) {
      this.serverError.set(accountErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }
}
