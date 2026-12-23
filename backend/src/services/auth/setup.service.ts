import type { SetupStatusResponse } from '@contracts';
import type { DataSource } from '../../config/env.js';
import type { Logger } from '../../lib/logger.js';
import { hashPassword } from '../../lib/password.js';
import type { AccountRepository } from '../../repositories/account.repository.js';
import type { HistoryImportFlag } from '../backups/history-import.js';
import type { JellyfinConnectionService } from '../settings/jellyfin-connection.js';
import { ACCOUNT_USER_ID, type AuthService, type ClientInfo, type LoginResult } from './auth.service.js';
import type { LoginThrottle } from './login-throttle.js';
import { formatCode, generateCode, normalizeCode, sameCode } from './one-time-code.js';
import type { RecoveryService } from './recovery.service.js';

export type SetupErrorCode = 'SETUP_ALREADY_DONE' | 'SETUP_CODE_INVALID' | 'TOO_MANY_ATTEMPTS';

export class SetupError extends Error {
  constructor(
    readonly code: SetupErrorCode,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = 'SetupError';
  }
}

export interface CreateAccountInput extends ClientInfo {
  setupCode: string;
  username: string;
  password: string;
}

export interface SetupServiceDeps {
  accounts: AccountRepository;
  connection: Pick<JellyfinConnectionService, 'describe'>;
  auth: AuthService;
  recovery: Pick<RecoveryService, 'generatePhrase'>;
  /** Reprise de l'historique d'une autre installation, proposée en dernière étape. */
  historyImport: Pick<HistoryImportFlag, 'offer' | 'pending'>;
  throttle: LoginThrottle;
  dataSource: DataSource;
  logger: Logger;
  now?: () => Date;
  /** Code imposé (tests uniquement) ; sinon un code aléatoire est tiré. */
  fixedCode?: string;
}

/** Saisie du code de configuration (même règle que tous les codes à usage unique). */
export const normalizeSetupCode = normalizeCode;
/** Présentation du code de configuration : ABCD-EFGH-JKMN. */
export const formatSetupCode = formatCode;

/**
 * Assistant de premier lancement : tant qu'aucun compte n'existe, n'importe qui peut ouvrir la page.
 * La création du compte exige donc un **code à usage unique** que seul l'administrateur du serveur
 * peut lire : il est écrit dans les journaux du backend (terminal en développement, journalctl ou
 * docker logs en production). Le code est gardé en mémoire et change à chaque démarrage ; il ne sert plus à rien
 * une fois le compte créé.
 */
export class SetupService {
  private code: string | null = null;
  private readonly now: () => Date;

  constructor(private readonly deps: SetupServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Au démarrage : sans compte, tire le code et l'écrit dans les journaux. */
  async initialize(): Promise<void> {
    if (!(await this.deps.accounts.exists())) this.ensureCode();
  }

  /** État de l'assistant (route publique : ne révèle ni l'adresse de Jellyfin ni le nom du compte). */
  async status(): Promise<SetupStatusResponse> {
    const accountCreated = await this.deps.accounts.exists();
    if (!accountCreated) this.ensureCode();
    const connection = await this.deps.connection.describe();
    return {
      accountCreated,
      jellyfinConfigured: connection.url !== null && connection.hasApiKey,
      jellyfinRequired: this.deps.dataSource === 'jellyfin',
      historyImportPending: accountCreated && (await this.deps.historyImport.pending()),
    };
  }

  /**
   * Crée le compte unique, tire sa phrase de secours (affichée une seule fois par l'assistant) puis
   * ouvre une session : l'assistant montre la phrase, enchaîne sur la connexion Jellyfin, puis propose
   * de reprendre l'historique d'une autre installation.
   */
  async createAccount(input: CreateAccountInput): Promise<LoginResult & { recoveryPhrase: string[] }> {
    const { accounts, throttle, logger } = this.deps;
    const decision = throttle.check(input.ip);
    if (!decision.allowed) throw new SetupError('TOO_MANY_ATTEMPTS', decision.retryAfterSeconds);
    if (await accounts.exists()) throw new SetupError('SETUP_ALREADY_DONE');

    if (!sameCode(normalizeCode(input.setupCode), this.ensureCode())) {
      throttle.recordFailure(input.ip);
      logger.warn({ ip: input.ip }, 'premier lancement : code de configuration incorrect');
      throw new SetupError('SETUP_CODE_INVALID');
    }

    const username = input.username.trim();
    const created = await accounts.create({ username, passwordHash: await hashPassword(input.password), now: this.now() });
    if (!created) throw new SetupError('SETUP_ALREADY_DONE');
    throttle.recordSuccess(input.ip);
    this.code = null;
    await this.deps.historyImport.offer();
    logger.info({ ip: input.ip }, 'premier lancement : compte de l’application créé');
    const { words } = await this.deps.recovery.generatePhrase();
    const session = await this.deps.auth.openSession({ id: ACCOUNT_USER_ID, name: username }, input);
    return { ...session, recoveryPhrase: words };
  }

  private ensureCode(): string {
    if (this.code === null) {
      this.code = this.deps.fixedCode !== undefined ? normalizeCode(this.deps.fixedCode) : generateCode();
      this.deps.logger.warn(
        `Premier lancement : aucun compte n’existe. Code de configuration à saisir dans l’assistant : ${formatCode(this.code)}`,
      );
    }
    return this.code;
  }
}
