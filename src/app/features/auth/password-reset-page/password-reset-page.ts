import { Component, ElementRef, Injector, afterNextRender, inject, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength, minLength, required, validate } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { IftaLabel } from '@openng/optimus-ui/iftalabel';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { apiErrorCode, apiErrorMessage } from '../../../core/api/api';
import { PASSWORD_MIN_LENGTH } from '../../../core/auth/account-policy';
import { AuthService, LOGIN_PATH } from '../../../core/auth/auth.service';
import { APP_NAME } from '../../../layout/navigation';
import { Logo } from '../../../shared/ui/logo/logo';
import { ThemeToggle } from '../../../layout/theme-toggle/theme-toggle';

type PasswordField = 'newPassword' | 'confirmation';

/** Message à afficher pour un échec de la réinitialisation. */
export function resetErrorMessage(error: unknown): string {
  return apiErrorCode(error) === 'RECOVERY_PHRASE_INVALID'
    ? $localize`Phrase de secours incorrecte. Vérifiez les 12 mots et leur ordre.`
    : apiErrorMessage(error);
}

/**
 * Mot de passe oublié (page publique), en deux temps :
 * 1. la phrase de secours (12 mots), vérifiée par le serveur sans rien changer ;
 * 2. une fois reconnue, le nouveau mot de passe (la phrase est renvoyée et revérifiée).
 * Toutes les sessions sont fermées par le serveur, qui en ouvre une nouvelle : on arrive directement
 * dans l'application. Sans la phrase : commande `prod:reset-password` sur le serveur (non rappelée
 * ici : pas de commande serveur sur une page publique).
 */
@Component({
  selector: 'app-password-reset-page',
  imports: [Logo, RouterLink, FormRoot, FormField, Button, Card, IftaLabel, InputText, Message, ThemeToggle],
  templateUrl: './password-reset-page.html',
  styleUrl: './password-reset-page.css',
})
export class PasswordResetPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly messages = inject(MessageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly text = {
    enterPhrase: $localize`Saisissez votre phrase de secours.`,
    phraseAccepted: $localize`Phrase reconnue : choisissez un nouveau mot de passe.`,
  };
  protected readonly appName = APP_NAME;
  protected readonly loginPath = LOGIN_PATH;
  protected readonly passwordMinLength = PASSWORD_MIN_LENGTH;
  /** Étape en cours : la phrase, puis le nouveau mot de passe une fois la phrase reconnue. */
  protected readonly step = signal<'phrase' | 'password'>('phrase');
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);

  private readonly phraseModel = signal({ phrase: '' });
  /** Champ signalé seulement une fois quitté (même règle que la page de connexion). */
  protected readonly phraseForm = form(
    this.phraseModel,
    (path) => {
      required(path.phrase, { when: ({ state }) => state.touched() });
      maxLength(path.phrase, 500);
    },
    { submission: { action: () => this.verify() } },
  );

  private readonly passwordModel = signal({ newPassword: '', confirmation: '' });
  protected readonly passwordForm = form(
    this.passwordModel,
    (path) => {
      required(path.newPassword, { when: ({ state }) => state.touched() });
      minLength(path.newPassword, PASSWORD_MIN_LENGTH);
      maxLength(path.newPassword, 1024);
      required(path.confirmation, { when: ({ state }) => state.touched() });
      validate(path.confirmation, ({ value, valueOf }) =>
        value() !== '' && value() !== valueOf(path.newPassword) ? { kind: 'mismatch' } : null,
      );
    },
    { submission: { action: () => this.submit() } },
  );

  protected showPhraseError(): boolean {
    const state = this.phraseForm.phrase();
    return state.touched() && state.invalid();
  }

  protected showError(field: PasswordField): boolean {
    const state = this.passwordForm[field]();
    return state.touched() && state.invalid();
  }

  /** Retour à la phrase (devenue invalide entre la vérification et le changement). */
  private backToPhrase(): void {
    this.serverError.set(null);
    this.passwordModel.set({ newPassword: '', confirmation: '' });
    this.passwordForm().reset();
    this.goTo('phrase');
  }

  /** Change d'étape et place le curseur dans son premier champ. */
  private goTo(step: 'phrase' | 'password'): void {
    this.step.set(step);
    const id = step === 'phrase' ? 'phrase-secours' : 'mot-de-passe-reinitialise';
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#${id}`)?.focus(), { injector: this.injector });
  }

  private async verify(): Promise<void> {
    this.serverError.set(null);
    this.submitting.set(true);
    try {
      await this.auth.verifyRecoveryPhrase(this.phraseModel().phrase.trim());
      this.goTo('password');
    } catch (error) {
      this.serverError.set(resetErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }

  private async submit(): Promise<void> {
    this.serverError.set(null);
    this.submitting.set(true);
    try {
      await this.auth.resetPassword({ phrase: this.phraseModel().phrase.trim(), newPassword: this.passwordModel().newPassword });
      this.messages.add({ severity: 'success', summary: $localize`Mot de passe modifié`, detail: $localize`Votre phrase de secours reste valable.`, life: 6000 });
      await this.router.navigateByUrl('/');
    } catch (error) {
      // Phrase devenue invalide entre-temps (nouvelle phrase générée) : retour à la première étape.
      if (apiErrorCode(error) === 'RECOVERY_PHRASE_INVALID') this.backToPhrase();
      this.serverError.set(resetErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }
}
