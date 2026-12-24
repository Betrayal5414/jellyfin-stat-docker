import type { Readable } from 'node:stream';
import type { Logger } from '../../lib/logger.js';
import type { LocalStateSnapshot } from '../../repositories/local-state.repository.js';
import type { BackupEntry, BackupService } from './backup-service.js';
import { runRestore, type MariadbTarget } from './mariadb-tools.js';
import { MessageError } from '../../lib/message-error.js';
import { serverMessage } from '../../http/messages.js';
import type { ApiMessageKey, ApiMessageParams } from '@contracts';

/**
 * Restauration d'une sauvegarde depuis l'interface, sans arrêter le backend :
 * 1. l'application passe en maintenance (l'API répond 503, sauf `/health` et `/maintenance`) et
 *    ses activités sont suspendues (suivi en direct, tâches planifiées, statistiques) ;
 * 2. une **sauvegarde de sécurité** de l'état actuel est prise (sans rotation) ;
 * 3. le fichier SQL est rejoué, puis les migrations manquantes sont appliquées ;
 * 4. toutes les sessions de connexion sont fermées (celles de la sauvegarde comprises), les
 *    statistiques sont reconstruites, puis les activités reprennent.
 * En cas d'échec après l'étape 2, la sauvegarde de sécurité est rechargée : la base revient à son
 * état d'avant. Une seule restauration à la fois ; l'état n'est gardé qu'en mémoire.
 *
 * Variante `keepLocalState` (reprise de l'historique d'une autre installation, assistant de premier
 * lancement) : le compte, les sessions de connexion et les paramètres propres à ce serveur sont mis
 * de côté avant le chargement puis remis ; personne n'est donc déconnecté.
 */

export interface RestoreOptions {
  /** Garde le compte, les sessions et les paramètres de cette installation (voir `LocalStateRepository`). */
  keepLocalState?: boolean;
  /** Dernière action avant la réussite ; en cas d'erreur, la base revient à son état d'avant. */
  onSucceeded?: () => Promise<void>;
}

export type RestoreStep = 'safety_backup' | 'restore' | 'migrate' | 'stats' | 'rollback';

export interface RestoreStatus {
  state: 'running' | 'succeeded' | 'failed';
  step: RestoreStep | null;
  backupId: string;
  backupCreatedAt: Date;
  startedAt: Date;
  finishedAt: Date | null;
  rolledBack: boolean;
  error: string | null;
  /** Clé de l'erreur (traduite par l'interface) ; absente pour une erreur technique. */
  errorKey?: ApiMessageKey;
  errorParams?: ApiMessageParams;
  safetyBackupId: string | null;
}

export interface RestoreServiceDependencies {
  backups: BackupService;
  target: MariadbTarget;
  /** Migrations connues de cette version de l'application. */
  knownMigrations: readonly string[];
  /** Applique les migrations en attente. */
  migrate: () => Promise<void>;
  /** Ferme toutes les sessions de connexion. */
  revokeSessions: () => Promise<void>;
  rebuildStats: () => Promise<unknown>;
  /** Suspend les activités qui écrivent dans la base ; renvoie la fonction qui les reprend. */
  pause: () => Promise<() => Promise<void>>;
  /** Opération incompatible en cours (sauvegarde, import) : message, sinon `null`. */
  busyReason: () => Promise<ApiMessageKey | null>;
  logger: Logger;
  now: () => Date;
  /** Rejoue un fichier SQL (substituable dans les tests). */
  restoreSql?: (target: MariadbTarget, input: Readable) => Promise<void>;
  /** État propre à cette installation, pour l'option `keepLocalState`. */
  localState?: {
    capture: () => Promise<LocalStateSnapshot>;
    restore: (snapshot: LocalStateSnapshot) => Promise<void>;
  };
}

/** Refus avant tout changement : `code` indique la réponse HTTP à donner. */
export class RestoreRefusedError extends MessageError {
  constructor(
    readonly code: 'not_found' | 'confirmation' | 'busy' | 'incompatible',
    key: ApiMessageKey,
    params?: ApiMessageParams,
  ) {
    super(key, params);
    this.name = 'RestoreRefusedError';
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class RestoreService {
  private current: RestoreStatus | null = null;
  private task: Promise<void> = Promise.resolve();
  private readonly restoreSql: (target: MariadbTarget, input: Readable) => Promise<void>;

  constructor(private readonly deps: RestoreServiceDependencies) {
    this.restoreSql = deps.restoreSql ?? runRestore;
  }

  /** Maintenance : une restauration est en cours, l'API est indisponible. */
  get active(): boolean {
    return this.current?.state === 'running';
  }

  /** Dernière restauration lancée depuis le démarrage (`null` : aucune). */
  status(): RestoreStatus | null {
    return this.current ? { ...this.current } : null;
  }

  /** Attend la fin de la restauration en cours (tests). */
  whenIdle(): Promise<void> {
    return this.task;
  }

  /**
   * Vérifie la demande puis lance la restauration en arrière-plan.
   * Refusée (`RestoreRefusedError`) sans rien modifier si la confirmation, le fichier ou le moment ne conviennent pas.
   */
  async start(id: string, confirm: string, options: RestoreOptions = {}): Promise<void> {
    if (this.active) throw new RestoreRefusedError('busy', 'restore.busy');
    if (confirm !== this.deps.backups.databaseName) {
      throw new RestoreRefusedError('confirmation', 'restore.confirmationMismatch');
    }
    const entry = await this.deps.backups.find(id);
    const sql = entry ? await this.deps.backups.fileOf(entry.id, 'sql') : null;
    if (!entry || !sql) throw new RestoreRefusedError('not_found', 'restore.notFound');
    const busy = await this.deps.busyReason();
    if (busy) throw new RestoreRefusedError('busy', busy);
    await this.checkCompatible(sql.path);
    // Vérifié de nouveau : une autre demande a pu commencer pendant la lecture du fichier.
    if (this.active) throw new RestoreRefusedError('busy', 'restore.busy');

    this.current = {
      state: 'running',
      step: 'safety_backup',
      backupId: entry.id,
      backupCreatedAt: entry.createdAt,
      startedAt: this.deps.now(),
      finishedAt: null,
      rolledBack: false,
      error: null,
      safetyBackupId: null,
    };
    this.deps.logger.warn({ backup: entry.id }, 'restore requested: application in maintenance');
    this.task = this.execute(entry, sql.path, options);
  }

  /** Refuse un fichier qui n'est pas une sauvegarde de l'application, ou d'une version plus récente. */
  private async checkCompatible(file: string): Promise<void> {
    let migrations: string[] | null;
    try {
      migrations = await this.deps.backups.migrationsOf(file);
    } catch (error) {
      throw new RestoreRefusedError('incompatible', 'restore.unreadable', { reason: message(error) });
    }
    if (!migrations) throw new RestoreRefusedError('incompatible', 'restore.notJellyfinStat');
    const unknown = migrations.filter((name) => !this.deps.knownMigrations.includes(name));
    if (unknown.length > 0) {
      throw new RestoreRefusedError('incompatible', 'restore.newerVersion', { migrations: unknown.join(', ') });
    }
  }

  private async execute(entry: BackupEntry, sqlPath: string, options: RestoreOptions): Promise<void> {
    let resume: (() => Promise<void>) | null = null;
    try {
      resume = await this.deps.pause();
      let safety: string;
      try {
        safety = (await this.deps.backups.run(undefined, { beforeRestore: true })).id;
        this.update({ safetyBackupId: safety });
      } catch (error) {
        // Rien n'a été modifié : la restauration est simplement abandonnée.
        this.finish('failed', { key: 'restore.safetyBackupFailed', params: { reason: message(error) } });
        return;
      }
      try {
        this.update({ step: 'restore' });
        const local = options.keepLocalState ? await this.localState().capture() : null;
        await this.restoreSql(this.deps.target, this.deps.backups.openSql(sqlPath));
        this.update({ step: 'migrate' });
        await this.afterLoad();
        if (local) await this.localState().restore(local);
        else await this.deps.revokeSessions();
        this.update({ step: 'stats' });
        await this.deps.rebuildStats();
        await options.onSucceeded?.();
        this.finish('succeeded', null);
        this.deps.logger.warn({ backup: entry.id, safety }, 'restore finished');
      } catch (error) {
        await this.rollback(safety, message(error));
      }
    } catch (error) {
      this.finish('failed', message(error));
    } finally {
      try {
        await resume?.();
      } catch (error) {
        this.deps.logger.error({ err: error }, 'resuming activity after the restore failed');
      }
    }
  }

  /** Recharge la sauvegarde de sécurité après un échec. */
  private async rollback(safety: string, cause: string): Promise<void> {
    this.deps.logger.error({ err: cause, safety }, 'restore failed: rolled back to the safety backup');
    this.update({ step: 'rollback' });
    try {
      const file = await this.deps.backups.fileOf(safety, 'sql');
      if (!file) throw new Error('safety backup file not found');
      await this.restoreSql(this.deps.target, this.deps.backups.openSql(file.path));
      await this.afterLoad();
      // `rolledBack` dit à l'interface que la base est revenue à son état d'avant.
      this.update({ rolledBack: true });
      this.finish('failed', cause);
    } catch (error) {
      this.finish('failed', { key: 'restore.rollbackFailed', params: { cause, reason: message(error), file: `${safety}.sql.gz` } });
    }
  }

  /** Après un chargement : migrations manquantes, ligne « en cours » de la sauvegarde retirée. */
  private async afterLoad(): Promise<void> {
    await this.deps.migrate();
    await this.deps.backups.forgetRunning();
  }

  private localState(): NonNullable<RestoreServiceDependencies['localState']> {
    if (!this.deps.localState) throw new Error('local state unavailable: keepLocalState option not possible');
    return this.deps.localState;
  }

  private update(patch: Partial<RestoreStatus>): void {
    if (this.current) this.current = { ...this.current, ...patch };
  }

  /** Fin de l'opération ; une erreur connue garde sa clé, traduite par l'interface. */
  private finish(state: 'succeeded' | 'failed', error: string | null | { key: ApiMessageKey; params: ApiMessageParams }): void {
    const fields =
      error === null || typeof error === 'string'
        ? { error, errorKey: undefined, errorParams: undefined }
        : { error: serverMessage(error.key, error.params), errorKey: error.key, errorParams: error.params };
    this.update({ state, ...fields, finishedAt: this.deps.now(), ...(state === 'succeeded' ? { step: null } : {}) });
  }
}
