import { DatePipe } from '@angular/common';
import { Component, inject, input, output, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength, required } from '@angular/forms/signals';
import type { RecoveryPhraseStatus } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { FloatLabel } from '@openng/optimus-ui/floatlabel';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { Tag } from '@openng/optimus-ui/tag';
import { apiErrorCode, apiErrorMessage } from '../../../core/api/api';
import { AuthService } from '../../../core/auth/auth.service';
import { RecoveryPhrase } from '../../../shared/ui/recovery-phrase/recovery-phrase';

/** Message à afficher pour un échec de la nouvelle phrase. */
export function regenerateErrorMessage(error: unknown): string {
  return apiErrorCode(error) === 'INVALID_CURRENT_PASSWORD' ? $localize`Le mot de passe actuel est incorrect.` : apiErrorMessage(error);
}

/**
 * Phrase de secours du compte (Paramètres → Compte) : sa date ou son absence (étiquette de l'en-tête,
 * alerte sans phrase), et une nouvelle phrase (mot de passe actuel exigé), montrée une seule fois.
 * L'ancienne ne sert plus.
 */
@Component({
  selector: 'app-recovery-phrase-settings',
  imports: [DatePipe, FormRoot, FormField, Button, Card, FloatLabel, InputText, Message, RecoveryPhrase, Tag],
  templateUrl: './recovery-phrase-settings.html',
  styleUrl: './recovery-phrase-settings.css',
})
export class RecoveryPhraseSettings {
  protected readonly text = {
    replaces: $localize`Une nouvelle phrase remplace l’ancienne.`,
    shownOnce: $localize`Elle sera affichée une seule fois.`,
    generateNew: $localize`Générer une nouvelle phrase`,
    generate: $localize`Générer la phrase`,
  };

  protected createdLabel(date: string | null): string {
    return $localize`Créée le ${date ?? ''}:date:`;
  }

  private readonly auth = inject(AuthService);

  /** État de la phrase ; `undefined` pendant le chargement. */
  readonly status = input<RecoveryPhraseStatus | undefined>();
  /** Nouvelle phrase tirée : l'état est à relire. */
  readonly regenerated = output<void>();

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** Mots de la nouvelle phrase, affichés jusqu'à ce qu'on les masque. */
  protected readonly newWords = signal<string[] | null>(null);

  private readonly model = signal({ currentPassword: '' });
  protected readonly phraseForm = form(
    this.model,
    (path) => {
      required(path.currentPassword, { when: ({ state }) => state.touched() });
      maxLength(path.currentPassword, 1024);
    },
    { submission: { action: () => this.regenerate() } },
  );

  protected showError(): boolean {
    const state = this.phraseForm.currentPassword();
    return state.touched() && state.invalid();
  }

  protected hidePhrase(): void {
    this.newWords.set(null);
  }

  private async regenerate(): Promise<void> {
    this.serverError.set(null);
    this.saving.set(true);
    try {
      const response = await this.auth.regenerateRecoveryPhrase(this.model().currentPassword);
      this.model.set({ currentPassword: '' });
      this.phraseForm().reset();
      this.newWords.set(response.words);
      this.regenerated.emit();
    } catch (error) {
      this.serverError.set(regenerateErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}
