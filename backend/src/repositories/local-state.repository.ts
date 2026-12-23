import type { Selectable } from 'kysely';
import type { Db } from '../db/database.js';
import type { AppAccountTable, AppSettingsTable, AuthSessionsTable, BackupRunsTable } from '../db/schema.js';

/** Lignes propres à cette installation, mises de côté avant de charger la base d'une autre. */
export interface LocalStateSnapshot {
  account: Selectable<AppAccountTable>[];
  sessions: Selectable<AuthSessionsTable>[];
  backupRuns: Selectable<BackupRunsTable>[];
  settings: Selectable<AppSettingsTable>[];
}

/**
 * État local d'une installation : le compte (et sa phrase de secours), les sessions de connexion,
 * l'historique des sauvegardes (qui décrit le dossier de ce serveur) et les paramètres, sauf ceux
 * de `importedSettingKeys`, repris de l'autre installation.
 * Sert à reprendre l'historique d'une autre installation sans toucher à ce qui appartient à celle-ci.
 */
export class LocalStateRepository {
  constructor(
    private readonly db: Db,
    private readonly importedSettingKeys: readonly string[],
  ) {}

  async capture(): Promise<LocalStateSnapshot> {
    const [account, sessions, backupRuns, settings] = await Promise.all([
      this.db.selectFrom('app_account').selectAll().execute(),
      this.db.selectFrom('auth_sessions').selectAll().execute(),
      this.db.selectFrom('backup_runs').selectAll().execute(),
      this.localSettings(this.db).selectAll().execute(),
    ]);
    return { account, sessions, backupRuns, settings };
  }

  /** Remplace, en une transaction, les lignes locales chargées depuis l'autre installation par celles mises de côté. */
  async restore(snapshot: LocalStateSnapshot): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('app_account').execute();
      await trx.deleteFrom('auth_sessions').execute();
      await trx.deleteFrom('backup_runs').execute();
      await this.localSettingsDelete(trx).execute();
      if (snapshot.account.length > 0) await trx.insertInto('app_account').values(snapshot.account).execute();
      if (snapshot.sessions.length > 0) await trx.insertInto('auth_sessions').values(snapshot.sessions).execute();
      if (snapshot.backupRuns.length > 0) await trx.insertInto('backup_runs').values(snapshot.backupRuns).execute();
      if (snapshot.settings.length > 0) await trx.insertInto('app_settings').values(snapshot.settings).execute();
    });
  }

  private localSettings(db: Db) {
    const query = db.selectFrom('app_settings');
    return this.importedSettingKeys.length > 0 ? query.where('key', 'not in', this.importedSettingKeys) : query;
  }

  private localSettingsDelete(db: Db) {
    const query = db.deleteFrom('app_settings');
    return this.importedSettingKeys.length > 0 ? query.where('key', 'not in', this.importedSettingKeys) : query;
  }
}
