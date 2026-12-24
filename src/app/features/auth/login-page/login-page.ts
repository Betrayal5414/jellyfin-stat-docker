import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength, required } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { IftaLabel } from '@openng/optimus-ui/iftalabel';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { apiErrorCode, apiErrorMessage } from '../../../core/api/api';
import { AuthService, PASSWORD_RESET_PATH, safeReturnUrl } from '../../../core/auth/auth.service';
import { Logo } from '../../../shared/ui/logo/logo';
import { DATE_TIME_FORMAT } from '../../../shared/pipes/format';
import { Wordmark } from '../../../shared/ui/wordmark/wordmark';
import { ThemeToggle } from '../../../layout/theme-toggle/theme-toggle';

/** Message à afficher pour un échec de connexion. */
export function loginErrorMessage(error: unknown): string {
  switch (apiErrorCode(error)) {
    case 'INVALID_CREDENTIALS':
      return $localize`Identifiant ou mot de passe incorrect.`;
    default:
      // Trop de tentatives, compte pas encore créé, serveur arrêté : message du serveur.
      return apiErrorMessage(error);
  }
}

/**
 * Page de connexion : carte Optimus, champs à libellé intégré (p-iftalabel), erreurs en p-message.
 * Le mot de passe reste un champ pInputText : p-password ne transmet ni aria-invalid ni
 * aria-describedby à son champ, ce qui couperait le lien entre le champ et son message d'erreur.
 */
@Component({
  selector: 'app-login-page',
  imports: [DatePipe, Logo, Wordmark, RouterLink, FormRoot, FormField, Button, Card, IftaLabel, InputText, Message, ThemeToggle],
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Page demandée avant la connexion (paramètre d'adresse `retour`). */
  readonly retour = input<string>();
  /** Date de la sauvegarde qui vient d'être restaurée (paramètre `restauree`, mis par `AuthService.restored`). */
  readonly restauree = input<string>();
  protected readonly restoredAt = computed(() => {
    const value = this.restauree();
    return value && !Number.isNaN(Date.parse(value)) ? value : null;
  });

  protected readonly passwordResetPath = PASSWORD_RESET_PATH;
  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);

  private readonly model = signal({ username: '', password: '' });
  /**
   * Champ obligatoire seulement une fois quitté : Signal Forms transmet l'état « invalide » à
   * pInputText, qui afficherait sinon les champs en rouge dès l'ouverture de la page. La soumission
   * marque tous les champs comme touchés : un champ vide bloque donc toujours l'envoi.
   */
  protected readonly loginForm = form(
    this.model,
    (path) => {
      required(path.username, { when: ({ state }) => state.touched() });
      maxLength(path.username, 128);
      required(path.password, { when: ({ state }) => state.touched() });
      maxLength(path.password, 1024);
    },
    { submission: { action: () => this.submit() } },
  );

  protected showError(field: 'username' | 'password'): boolean {
    const state = this.loginForm[field]();
    return state.touched() && state.invalid();
  }

  private async submit(): Promise<void> {
    this.serverError.set(null);
    this.submitting.set(true);
    try {
      const { username, password } = this.model();
      await this.auth.login({ username: username.trim(), password });
      await this.router.navigateByUrl(safeReturnUrl(this.retour()));
    } catch (error) {
      this.serverError.set(loginErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }
}
