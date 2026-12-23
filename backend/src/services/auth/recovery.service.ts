import type { Logger } from '../../lib/logger.js';
import { hashPassword } from '../../lib/password.js';
import type { AccountRepository } from '../../repositories/account.repository.js';
import { ACCOUNT_USER_ID, AuthError, type AuthService, type ClientInfo, type LoginResult } from './auth.service.js';
import type { LoginThrottle } from './login-throttle.js';
import { generatePhrase, matchesPhrase, phraseHash } from './recovery-phrase.js';

export interface ResetPasswordInput extends ClientInfo {
  phrase: string;
  newPassword: string;
}

export interface RecoveryPhraseStatus {
  configured: boolean;
  createdAt: Date | null;
}

export interface RecoveryServiceDeps {
  accounts: AccountRepository;
  auth: AuthService;
  throttle: LoginThrottle;
  logger: Logger;
  now?: () => Date;
}

/**
 * Mot de passe oublié, sans accès au serveur : la **phrase de secours** (01/12/2026, à la place des
 * dix codes et du code écrit dans les journaux). 12 mots tirés au hasard (`recovery-phrase.ts`),
 * montrés une seule fois (création du compte, ou nouvelle phrase dans les paramètres, mot de passe
 * actuel exigé) ; seule leur empreinte est gardée. La phrase reste valable après usage.
 * La réinitialisation ferme toutes les sessions puis en ouvre une : on arrive connecté. Les échecs
 * passent par la même limitation que la connexion. Dernier recours, sur le serveur :
 * `prod:reset-password`.
 */
export class RecoveryService {
  private readonly now: () => Date;

  constructor(private readonly deps: RecoveryServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Tire une nouvelle phrase (l'ancienne ne sert plus) et la renvoie, avec sa date. */
  async generatePhrase(): Promise<{ words: string[]; createdAt: Date }> {
    const words = generatePhrase();
    const createdAt = this.now();
    if (!(await this.deps.accounts.setRecoveryPhrase(phraseHash(words), createdAt))) throw new AuthError('SETUP_REQUIRED');
    this.deps.logger.info('phrase de secours du compte renouvelée');
    return { words, createdAt };
  }

  async status(): Promise<RecoveryPhraseStatus> {
    const phrase = await this.deps.accounts.getRecoveryPhrase();
    return { configured: phrase?.hash != null, createdAt: phrase?.createdAt ?? null };
  }

  /** Nouvelle phrase depuis les paramètres : le mot de passe actuel est exigé. */
  async regenerate(input: { currentPassword: string; ip: string }): Promise<{ words: string[]; createdAt: Date }> {
    await this.deps.auth.confirmPassword(input.currentPassword, input.ip);
    return this.generatePhrase();
  }

  /**
   * Première étape de « Mot de passe oublié » : la phrase est-elle la bonne ? Rien n'est modifié.
   * Les échecs comptent dans la limite des essais, comme pour la réinitialisation elle-même.
   */
  async verifyPhrase(input: { phrase: string; ip: string }): Promise<void> {
    await this.checkPhrase(input);
  }

  async resetPassword(input: ResetPasswordInput): Promise<LoginResult> {
    const { logger, accounts, auth } = this.deps;
    const account = await this.checkPhrase(input);

    await accounts.updatePassword(await hashPassword(input.newPassword), this.now());
    const revokedSessions = await auth.revokeAllSessions();
    logger.info({ ip: input.ip, revokedSessions }, 'mot de passe du compte réinitialisé par la phrase de secours');
    return auth.openSession({ id: ACCOUNT_USER_ID, name: account.username }, input);
  }

  /** Vérifie la phrase saisie (limite d'essais comprise) ; renvoie le compte. */
  private async checkPhrase(input: { phrase: string; ip: string }) {
    const { throttle, logger, accounts } = this.deps;
    const decision = throttle.check(input.ip);
    if (!decision.allowed) throw new AuthError('TOO_MANY_ATTEMPTS', decision.retryAfterSeconds);
    const account = await accounts.get();
    if (!account) throw new AuthError('SETUP_REQUIRED');
    const phrase = await accounts.getRecoveryPhrase();
    if (!phrase?.hash || !matchesPhrase(input.phrase, phrase.hash)) {
      throttle.recordFailure(input.ip);
      logger.warn({ ip: input.ip }, 'mot de passe oublié : phrase de secours incorrecte');
      throw new AuthError('RECOVERY_PHRASE_INVALID');
    }
    throttle.recordSuccess(input.ip);
    return account;
  }
}
