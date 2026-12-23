import type { AuthUser } from '@contracts';
import { randomToken, sha256Hex } from '../../lib/hash.js';
import type { Logger } from '../../lib/logger.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import type { AccountRepository } from '../../repositories/account.repository.js';
import type { AuthSessionRepository } from '../../repositories/auth-session.repository.js';
import type { LoginThrottle } from './login-throttle.js';

export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'INVALID_CURRENT_PASSWORD'
  | 'RECOVERY_PHRASE_INVALID'
  | 'TOO_MANY_ATTEMPTS'
  | 'SETUP_REQUIRED';

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = 'AuthError';
  }
}

export interface AuthContext {
  sessionId: number;
  user: AuthUser;
  expiresAt: Date;
}

export interface ClientInfo {
  ip: string;
  userAgent: string | null;
}

export interface LoginInput extends ClientInfo {
  username: string;
  password: string;
}

export interface LoginResult {
  token: string;
  user: AuthUser;
  expiresAt: Date;
}

export interface ChangePasswordInput {
  context: AuthContext;
  currentPassword: string;
  newPassword: string;
  ip: string;
}

export interface AuthServiceDeps {
  sessions: AuthSessionRepository;
  accounts: AccountRepository;
  sessionTtlHours: number;
  throttle: LoginThrottle;
  logger: Logger;
  now?: () => Date;
}

/** Une session n'est prolongée (écriture en base) qu'au plus une fois par intervalle. */
const RENEWAL_INTERVAL_MS = 5 * 60_000;
/** Identifiant fixe du compte unique dans les sessions (`auth_sessions.user_id`). */
export const ACCOUNT_USER_ID = 'account';

/** Comparaison des noms de compte : sans tenir compte de la casse (comme Jellyfin). */
function sameUsername(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('fr') === b.trim().toLocaleLowerCase('fr');
}

/**
 * Connexion par le compte unique de l'application, créé par l'assistant de premier lancement.
 * Aucun appel à Jellyfin : la connexion fonctionne même si le serveur Jellyfin est arrêté.
 */
export class AuthService {
  private readonly now: () => Date;

  constructor(private readonly deps: AuthServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  get sessionTtlSeconds(): number {
    return this.deps.sessionTtlHours * 3600;
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const { throttle, logger } = this.deps;
    this.checkThrottle(input.ip);

    const account = await this.deps.accounts.get();
    if (!account) throw new AuthError('SETUP_REQUIRED');

    // Le mot de passe est toujours vérifié, même si le nom ne correspond pas : la durée de la
    // réponse ne révèle pas lequel des deux est faux.
    const passwordOk = await verifyPassword(input.password, account.passwordHash);
    if (!passwordOk || !sameUsername(input.username, account.username)) {
      throttle.recordFailure(input.ip);
      logger.warn({ ip: input.ip }, 'échec de connexion');
      throw new AuthError('INVALID_CREDENTIALS');
    }

    throttle.recordSuccess(input.ip);
    return this.openSession({ id: ACCOUNT_USER_ID, name: account.username }, input);
  }

  /** Ouvre une session pour un utilisateur déjà vérifié (connexion, création du compte). */
  async openSession(user: AuthUser, client: ClientInfo): Promise<LoginResult> {
    const token = randomToken();
    const createdAt = this.now();
    const expiresAt = new Date(createdAt.getTime() + this.sessionTtlSeconds * 1000);
    await this.deps.sessions.create({
      tokenHash: sha256Hex(token),
      userId: user.id,
      userName: user.name,
      authSource: 'local',
      createdAt,
      expiresAt,
      ip: client.ip,
      userAgent: client.userAgent?.slice(0, 255) ?? null,
    });
    this.deps.logger.info({ ip: client.ip }, 'connexion réussie');
    return { token, user, expiresAt };
  }

  /** Valide un jeton de session et la prolonge si nécessaire. `null` si invalide ou expirée. */
  async authenticate(token: string): Promise<{ context: AuthContext; renewed: boolean } | null> {
    const now = this.now();
    const session = await this.deps.sessions.findActiveByTokenHash(sha256Hex(token), now);
    if (!session) return null;

    const user: AuthUser = { id: session.userId, name: session.userName };
    if (now.getTime() - session.lastSeenAt.getTime() < RENEWAL_INTERVAL_MS) {
      return { context: { sessionId: session.id, user, expiresAt: session.expiresAt }, renewed: false };
    }
    const expiresAt = new Date(now.getTime() + this.sessionTtlSeconds * 1000);
    await this.deps.sessions.touch(session.id, now, expiresAt);
    return { context: { sessionId: session.id, user, expiresAt }, renewed: true };
  }

  async logout(token: string): Promise<void> {
    await this.deps.sessions.revokeByTokenHash(sha256Hex(token), this.now());
  }

  /**
   * Change le mot de passe (l'actuel est exigé). Les autres sessions ouvertes sont fermées ;
   * celle qui fait la demande reste valide.
   */
  async changePassword(input: ChangePasswordInput): Promise<void> {
    const { logger, accounts, sessions } = this.deps;
    await this.confirmPassword(input.currentPassword, input.ip);
    const now = this.now();
    await accounts.updatePassword(await hashPassword(input.newPassword), now);
    const revoked = await sessions.revokeAll(now, input.context.sessionId);
    logger.info({ ip: input.ip, revokedSessions: revoked }, 'mot de passe du compte modifié');
  }

  /**
   * Vérifie le mot de passe actuel avant une action sensible (changement du mot de passe, nouvelle
   * série de codes de secours). Les échecs comptent comme ceux de la connexion.
   */
  async confirmPassword(password: string, ip: string): Promise<void> {
    const { throttle, logger, accounts } = this.deps;
    this.checkThrottle(ip);
    const account = await accounts.get();
    if (!account) throw new AuthError('SETUP_REQUIRED');
    if (!(await verifyPassword(password, account.passwordHash))) {
      throttle.recordFailure(ip);
      logger.warn({ ip }, 'action refusée : mot de passe actuel incorrect');
      throw new AuthError('INVALID_CURRENT_PASSWORD');
    }
    throttle.recordSuccess(ip);
  }

  /** Ferme toutes les sessions (après une restauration de la base ou une réinitialisation du mot de passe). */
  async revokeAllSessions(): Promise<number> {
    return this.deps.sessions.revokeAll(this.now());
  }

  private checkThrottle(ip: string): void {
    const decision = this.deps.throttle.check(ip);
    if (!decision.allowed) {
      this.deps.logger.warn({ ip }, 'tentative bloquée : trop d’échecs');
      throw new AuthError('TOO_MANY_ATTEMPTS', decision.retryAfterSeconds);
    }
  }
}
