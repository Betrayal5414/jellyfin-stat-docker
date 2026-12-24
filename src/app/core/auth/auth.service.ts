import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import type {
  AuthSessionResponse,
  AuthUser,
  ChangePasswordRequest,
  LoginRequest,
  RecoveryPhraseResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
} from '@contracts';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiUrl, handledByCaller } from '../api/api';

/** Page de connexion et paramètre de retour vers la page demandée. */
export const LOGIN_PATH = '/connexion';
/** Page « Mot de passe oublié » (codes de secours, ou code écrit dans les journaux). */
export const PASSWORD_RESET_PATH = '/mot-de-passe-oublie';
export const RETURN_PARAM = 'retour';
/** Date de la sauvegarde restaurée, affichée par la page de connexion. */
export const RESTORED_PARAM = 'restauree';

/** Adresse interne sûre pour le retour après connexion (jamais une adresse externe). */
export function safeReturnUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  return value.startsWith(LOGIN_PATH) || value.startsWith(PASSWORD_RESET_PATH) ? '/' : value;
}

/**
 * Session de l'utilisateur. Le jeton est un cookie HttpOnly géré par le navigateur : l'application ne
 * le voit jamais. Elle sait seulement qui est connecté (`GET /auth/me`).
 */
@Service()
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly messages = inject(MessageService);
  private readonly current = signal<AuthUser | null>(null);
  private checked = false;
  private pending: Promise<boolean> | null = null;
  private expiryNotified = false;

  readonly user = this.current.asReadonly();
  readonly isAuthenticated = computed(() => this.current() !== null);

  /** Vérifie (une fois) s'il existe une session valide. */
  ensureSession(): Promise<boolean> {
    if (this.checked) return Promise.resolve(this.current() !== null);
    this.pending ??= firstValueFrom(this.http.get<AuthSessionResponse>(apiUrl('auth/me'), { context: handledByCaller() }))
      .then((session) => {
        this.current.set(session.user);
        return true;
      })
      .catch((error: unknown) => {
        // 401 : pas de session. Autre erreur (serveur arrêté) : on considère aussi qu'il faut se connecter.
        if (!(error instanceof HttpErrorResponse)) throw error;
        this.current.set(null);
        return false;
      })
      .finally(() => {
        this.checked = true;
        this.pending = null;
      });
    return this.pending;
  }

  /** Connexion ; les erreurs (identifiants, trop de tentatives…) sont gérées par le formulaire. */
  async login(credentials: LoginRequest): Promise<AuthUser> {
    const session = await firstValueFrom(
      this.http.post<AuthSessionResponse>(apiUrl('auth/login'), credentials, { context: handledByCaller() }),
    );
    this.startSession(session);
    return session.user;
  }

  /** Session ouverte par le serveur (connexion, ou création du compte au premier lancement). */
  startSession(session: AuthSessionResponse): void {
    this.current.set(session.user);
    this.checked = true;
    this.expiryNotified = false;
  }

  /**
   * Change le mot de passe (les autres sessions sont fermées). Erreurs affichées par le formulaire ;
   * un mot de passe actuel faux répond 403, un 401 signale donc bien une session expirée.
   */
  async changePassword(body: ChangePasswordRequest): Promise<void> {
    const context = new HttpContext().set(SILENT_ERRORS, true);
    await firstValueFrom(this.http.put<void>(apiUrl('auth/password'), body, { context }));
  }

  /** Mot de passe oublié, première étape : la phrase est-elle la bonne ? (rien n'est modifié ; erreurs gérées par la page) */
  async verifyRecoveryPhrase(phrase: string): Promise<void> {
    await firstValueFrom(this.http.post<void>(apiUrl('auth/password-reset/verify'), { phrase }, { context: handledByCaller() }));
  }

  /** Mot de passe oublié : réinitialise avec la phrase de secours, puis ouvre la session renvoyée par le serveur. */
  async resetPassword(body: ResetPasswordRequest): Promise<ResetPasswordResponse> {
    const response = await firstValueFrom(
      this.http.post<ResetPasswordResponse>(apiUrl('auth/password-reset'), body, { context: handledByCaller() }),
    );
    this.startSession(response);
    return response;
  }

  /** Nouvelle phrase de secours (mot de passe actuel exigé ; erreurs affichées par le formulaire). */
  regenerateRecoveryPhrase(currentPassword: string): Promise<RecoveryPhraseResponse> {
    const context = new HttpContext().set(SILENT_ERRORS, true);
    return firstValueFrom(this.http.post<RecoveryPhraseResponse>(apiUrl('auth/recovery-phrase'), { currentPassword }, { context }));
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post<void>(apiUrl('auth/logout'), null, { context: handledByCaller() }));
    } finally {
      this.clear();
      await this.router.navigateByUrl(LOGIN_PATH);
    }
  }

  /** Session expirée pendant l'utilisation (401) : retour à la connexion, puis à la page en cours. */
  sessionExpired(): void {
    const wasAuthenticated = this.current() !== null;
    this.clear();
    if (wasAuthenticated && !this.expiryNotified) {
      this.expiryNotified = true;
      this.messages.add({ severity: 'warn', summary: $localize`Session expirée`, detail: $localize`Reconnectez-vous pour continuer.`, life: 6000 });
    }
    const current = this.router.url;
    if (current.startsWith(LOGIN_PATH) || current.startsWith(PASSWORD_RESET_PATH)) return;
    void this.router.navigate([LOGIN_PATH], { queryParams: { [RETURN_PARAM]: safeReturnUrl(current) } });
  }

  /**
   * Base restaurée : toutes les sessions ont été fermées par le serveur. Retour à la connexion, qui
   * affiche la date de la sauvegarde (paramètre `restauree`).
   */
  async restored(backupCreatedAt: string): Promise<void> {
    this.clear();
    await this.router.navigate([LOGIN_PATH], { queryParams: { [RESTORED_PARAM]: backupCreatedAt } });
  }

  private clear(): void {
    this.current.set(null);
    this.checked = true;
  }
}
