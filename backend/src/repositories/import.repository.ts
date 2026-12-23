import type { Insertable } from 'kysely';
import type { Db } from '../db/database.js';
import type {
  DevicesTable,
  ImportIssuesTable,
  LibrariesTable,
  MediaFilesTable,
  MediaItemsTable,
  PlaybackSessionsTable,
  UsersTable,
} from '../db/schema.js';

/**
 * Accès à la base pour l'import Jellystat. Règle : INSÉRER CE QUI MANQUE, sans jamais modifier une
 * ligne existante (les données synchronisées depuis Jellyfin sont plus récentes que l'export).
 * Un doublon est reconnu à l'erreur de clé unique de MariaDB (ER_DUP_ENTRY, 1062), qui n'annule
 * que l'instruction concernée, pas la transaction.
 */

export type InsertOutcome = 'inserted' | 'existing';

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'errno' in error && error.errno === 1062;
}

async function insertIfMissing(run: () => Promise<unknown>): Promise<InsertOutcome> {
  try {
    await run();
    return 'inserted';
  } catch (error) {
    if (isDuplicateKeyError(error)) return 'existing';
    throw error;
  }
}

export interface KnownItem {
  type: MediaItemsTable['type'];
  libraryId: string | null;
  seriesId: string | null;
  seasonId: string | null;
  runtimeTicks: number | null;
}

export class ImportRepository {
  constructor(private readonly db: Db) {}

  insertLibrary(row: Insertable<LibrariesTable>): Promise<InsertOutcome> {
    return insertIfMissing(() => this.db.insertInto('libraries').values(row).execute());
  }

  insertUser(row: Insertable<UsersTable>): Promise<InsertOutcome> {
    return insertIfMissing(() => this.db.insertInto('users').values(row).execute());
  }

  insertItem(row: Insertable<MediaItemsTable>): Promise<InsertOutcome> {
    return insertIfMissing(() => this.db.insertInto('media_items').values(row).execute());
  }

  insertFile(row: Insertable<MediaFilesTable>): Promise<InsertOutcome> {
    return insertIfMissing(() => this.db.insertInto('media_files').values(row).execute());
  }

  insertDevice(row: Insertable<DevicesTable>): Promise<InsertOutcome> {
    return insertIfMissing(() => this.db.insertInto('devices').values(row).execute());
  }

  async insertSession(row: Insertable<PlaybackSessionsTable>): Promise<number> {
    const result = await this.db.insertInto('playback_sessions').values(row).executeTakeFirstOrThrow();
    return Number(result.insertId);
  }

  async sessionExistsByLegacyId(legacyId: string): Promise<boolean> {
    const row = await this.db.selectFrom('playback_sessions').select('id').where('legacy_id', '=', legacyId).executeTakeFirst();
    return row !== undefined;
  }

  async findItem(id: string): Promise<KnownItem | null> {
    const row = await this.db
      .selectFrom('media_items')
      .select(['type', 'library_id', 'series_id', 'season_id', 'runtime_ticks'])
      .where('id', '=', id)
      .executeTakeFirst();
    return row
      ? { type: row.type, libraryId: row.library_id, seriesId: row.series_id, seasonId: row.season_id, runtimeTicks: row.runtime_ticks }
      : null;
  }

  async userExists(id: string): Promise<boolean> {
    return (await this.db.selectFrom('users').select('id').where('id', '=', id).executeTakeFirst()) !== undefined;
  }

  // --- Suivi des imports (hors transaction : conservé même pour une simulation) --------------

  async startRun(fileName: string, fileSha256: string, mode: 'dry_run' | 'apply', startedAt: Date): Promise<number> {
    const result = await this.db
      .insertInto('import_runs')
      .values({ source: 'jellystat_jsonl', file_name: fileName.slice(0, 255), file_sha256: fileSha256, mode, status: 'running', started_at: startedAt })
      .executeTakeFirstOrThrow();
    return Number(result.insertId);
  }

  async finishRun(id: number, status: 'success' | 'failed', counters: unknown, finishedAt: Date): Promise<void> {
    await this.db
      .updateTable('import_runs')
      .set({ status, counters: JSON.stringify(counters), finished_at: finishedAt })
      .where('id', '=', id)
      .execute();
  }

  async addIssues(issues: readonly Insertable<ImportIssuesTable>[]): Promise<void> {
    for (let i = 0; i < issues.length; i += 500) {
      await this.db.insertInto('import_issues').values(issues.slice(i, i + 500)).execute();
    }
  }

  /** Imports appliqués avec succès du même fichier (même empreinte). */
  async appliedRunsForFile(fileSha256: string): Promise<number> {
    const row = await this.db
      .selectFrom('import_runs')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('file_sha256', '=', fileSha256)
      .where('mode', '=', 'apply')
      .where('status', '=', 'success')
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  async listRuns(limit: number) {
    return this.db.selectFrom('import_runs').selectAll().orderBy('id', 'desc').limit(limit).execute();
  }

  /** Supprime un import et ses anomalies. Les données importées ne sont pas touchées. */
  async deleteRun(id: number): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('import_issues').where('run_id', '=', id).execute();
      await trx.deleteFrom('import_runs').where('id', '=', id).execute();
    });
  }

  /** Nombre d'imports (simulations comprises) du fichier d'empreinte donnée. */
  async countRunsForFile(fileSha256: string): Promise<number> {
    const row = await this.db
      .selectFrom('import_runs')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('file_sha256', '=', fileSha256)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  async findRun(id: number) {
    return this.db.selectFrom('import_runs').selectAll().where('id', '=', id).executeTakeFirst();
  }

  async listIssues(runId: number, limit: number) {
    return this.db
      .selectFrom('import_issues')
      .select(['line_no', 'table_name', 'severity', 'code', 'message'])
      .where('run_id', '=', runId)
      .orderBy('id')
      .limit(limit)
      .execute();
  }
}
