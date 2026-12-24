import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength, minLength, required, validate } from '@angular/forms/signals';
import type { RecoveryPhraseStatus } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { apiErrorCode, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { PASSWORD_MIN_LENGTH } from '../../../core/auth/account-policy';
import { AuthService } from '../../../core/auth/auth.service';
import { RecoveryPhraseSettings } from '../recovery-phrase-settings/recovery-phrase-settings';
import {FloatLabel} from "@openng/optimus-ui/floatlabel";

type PasswordField = 'currentPassword' | 'newPassword' | 'confirmation';

const EMPTY = { currentPassword: '', newPassword: '', confirmation: '' };

/** Message à afficher pour un échec du changement de mot de passe. */
export function passwordErrorMessage(error: unknown): string {
  return apiErrorCode(error) === 'INVALID_CURRENT_PASSWORD' ? $localize`Le mot de passe actuel est incorrect.` : apiErrorMessage(error);
}

/**
 * Onglet « Compte » : le compte unique de l'application (créé au premier lancement), sa phrase de
 * secours (mot de passe oublié) et le changement de son mot de passe. Les autres sessions ouvertes
 * sont fermées par le serveur.
 */
@Component({
  selector: 'app-account-settings',
  imports: [FormRoot, FormField, Button, Card, InputText, Message, FloatLabel, RecoveryPhraseSettings],
  templateUrl: './account-settings.html',
  styleUrl: './account-settings.css',
})
export class AccountSettings {
  private readonly auth = inject(AuthService);
  private readonly messages = inject(MessageService);

  protected readonly userName = computed(() => this.auth.user()?.name ?? '—');
  /** État de la phrase de secours (jamais la phrase elle-même). */
  protected readonly recoveryStatus = httpResource<RecoveryPhraseStatus>(() => apiUrl('auth/recovery-phrase'));
  protected readonly passwordMinLength = PASSWORD_MIN_LENGTH;
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  private readonly model = signal({ ...EMPTY });
  protected readonly passwordForm = form(
    this.model,
    (path) => {
      required(path.currentPassword, { when: ({ state }) => state.touched() });
      maxLength(path.currentPassword, 1024);
      required(path.newPassword, { when: ({ state }) => state.touched() });
      minLength(path.newPassword, PASSWORD_MIN_LENGTH);
      maxLength(path.newPassword, 1024);
      required(path.confirmation, { when: ({ state }) => state.touched() });
      validate(path.confirmation, ({ value, valueOf }) =>
        value() !== '' && value() !== valueOf(path.newPassword) ? { kind: 'mismatch' } : null,
      );
    },
    { submission: { action: () => this.save() } },
  );

  protected showError(field: PasswordField): boolean {
    const state = this.passwordForm[field]();
    return state.touched() && state.invalid();
  }

  private async save(): Promise<void> {
    this.serverError.set(null);
    this.saving.set(true);
    try {
      const { currentPassword, newPassword } = this.model();
      await this.auth.changePassword({ currentPassword, newPassword });
      this.model.set({ ...EMPTY });
      this.passwordForm().reset();
      this.messages.add({
        severity: 'success',
        summary: $localize`Mot de passe modifié`,
        detail: $localize`Les autres sessions ouvertes ont été fermées.`,
        life: 5000,
      });
    } catch (error) {
      this.serverError.set(passwordErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}
