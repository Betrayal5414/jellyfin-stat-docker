import type { SetupStatusResponse } from '@contracts';
import type { DataSource } from '../../config/env.js';
import type { Logger } from '../../lib/logger.js';
import { hashPassword } from '../../lib/password.js';
import type { AccountRepository } from '../../repositories/account.repository.js';
import type { HistoryImportFlag } from '../backups/history-import.js';
import type { JellyfinConnectionService } from '../settings/jellyfin-connection.js';
import { ACCOUNT_USER_ID, type AuthService, type ClientInfo, type LoginResult } from './auth.service.js';
import type { RecoveryService } from './recovery.service.js';

export type SetupErrorCode = 'SETUP_ALREADY_DONE';

export class SetupError extends Error {
  constructor(readonly code: SetupErrorCode) {
    super(code);
    this.name = 'SetupError';
  }
}

export interface CreateAccountInput extends ClientInfo {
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
  dataSource: DataSource;
  logger: Logger;
  now?: () => Date;
}

/**
 * Assistant de premier lancement : tant qu'aucun compte n'existe, la première personne qui ouvre
 * l'application le crée, sans code (choix de l'utilisateur, 23/12/2026, comme Jellyfin ou Jellystat).
 * Une fois le compte créé, toute nouvelle création est refusée.
 */
export class SetupService {
  private readonly now: () => Date;

  constructor(private readonly deps: SetupServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Au démarrage : sans compte, invite à le créer dans les journaux. */
  async initialize(): Promise<void> {
    if (!(await this.deps.accounts.exists())) {
      this.deps.logger.warn('Premier lancement : aucun compte n’existe, ouvrez l’application pour créer le compte.');
    }
  }

  /** État de l'assistant (route publique : ne révèle ni l'adresse de Jellyfin ni le nom du compte). */
  async status(): Promise<SetupStatusResponse> {
    const accountCreated = await this.deps.accounts.exists();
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
    const { accounts, logger } = this.deps;
    if (await accounts.exists()) throw new SetupError('SETUP_ALREADY_DONE');

    const username = input.username.trim();
    const created = await accounts.create({ username, passwordHash: await hashPassword(input.password), now: this.now() });
    if (!created) throw new SetupError('SETUP_ALREADY_DONE');
    await this.deps.historyImport.offer();
    logger.info({ ip: input.ip }, 'premier lancement : compte de l’application créé');
    const { words } = await this.deps.recovery.generatePhrase();
    const session = await this.deps.auth.openSession({ id: ACCOUNT_USER_ID, name: username }, input);
    return { ...session, recoveryPhrase: words };
  }
}
