import type { Db } from '../db/database.js';
import type { BackupRunsTable } from '../db/schema.js';

export type BackupType = BackupRunsTable['type'];

export interface BackupRunRow {
  id: number;
  type: BackupType;
  fileName: string;
  sizeBytes: number | null;
  status: BackupRunsTable['status'];
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

/** Historique des sauvegardes (table backup_runs). */
export class BackupRepository {
  constructor(private readonly db: Db) {}

  async start(type: BackupType, fileName: string, at: Date): Promise<number> {
    const result = await this.db
      .insertInto('backup_runs')
      .values({ type, file_name: fileName, status: 'running', created_at: at })
      .executeTakeFirstOrThrow();
    return Number(result.insertId);
  }

  async finish(id: number, outcome: { status: 'success' | 'failed'; sizeBytes: number | null; error: string | null }, at: Date): Promise<void> {
    await this.db
      .updateTable('backup_runs')
      .set({ status: outcome.status, size_bytes: outcome.sizeBytes, error: outcome.error?.slice(0, 2000) ?? null, finished_at: at })
      .where('id', '=', id)
      .execute();
  }

  /** Sauvegardes restées « en cours » (arrêt du backend pendant l'écriture) : marquées en échec. */
  async failRunning(at: Date, reason = 'interrompue (arrêt du backend pendant la sauvegarde)'): Promise<number> {
    const result = await this.db
      .updateTable('backup_runs')
      .set({ status: 'failed', error: reason, finished_at: at })
      .where('status', '=', 'running')
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  /**
   * Lignes « en cours » d'une base restaurée : la sauvegarde SQL contient sa propre ligne, prise
   * pendant son écriture. Ces sauvegardes ont abouti (le fichier restauré en est la preuve) : les
   * lignes sont retirées plutôt que marquées en échec, qui serait faux.
   */
  async deleteRunning(): Promise<number> {
    const result = await this.db.deleteFrom('backup_runs').where('status', '=', 'running').executeTakeFirst();
    return Number(result.numDeletedRows);
  }

  /** Dernière sauvegarde en échec (`null` s'il n'y en a aucune). */
  async latestFailure(): Promise<BackupRunRow | null> {
    const row = await this.db.selectFrom('backup_runs').selectAll().where('status', '=', 'failed').orderBy('id', 'desc').limit(1).executeTakeFirst();
    return row ? toRow(row) : null;
  }

  /** Retire de l'historique les lignes des fichiers supprimés. */
  async deleteByFileNames(fileNames: readonly string[]): Promise<void> {
    if (fileNames.length === 0) return;
    await this.db.deleteFrom('backup_runs').where('file_name', 'in', fileNames).execute();
  }
}

function toRow(row: { id: number; type: BackupType; file_name: string; size_bytes: number | null; status: BackupRunsTable['status']; error: string | null; created_at: Date; finished_at: Date | null }): BackupRunRow {
  return {
    id: row.id,
    type: row.type,
    fileName: row.file_name,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}
