import { sql } from 'kysely';
import type { Db } from '../db/database.js';

/**
 * Tables de l'export JSONL applicatif, dans l'ordre des dépendances : les données propres à
 * l'application (catalogue, lectures, imports). Absentes volontairement : les sessions de connexion
 * (jetons), le compte (empreinte du mot de passe), les paramètres (clé API chiffrée), les tâches et
 * les statistiques (recalculables).
 */
export const EXPORT_TABLES = [
  'libraries',
  'users',
  'devices',
  'media_items',
  'media_files',
  'playback_sessions',
  'playback_events',
  'import_runs',
  'import_issues',
] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number];

/** Colonnes JSON (lues en texte, option jsonStrings) : décodées pour un export lisible. */
const JSON_COLUMNS: Readonly<Record<ExportTable, readonly string[]>> = {
  libraries: [],
  users: [],
  devices: [],
  media_items: ['genres', 'image_tags'],
  media_files: ['media_streams'],
  playback_sessions: ['transcode_info', 'media_streams'],
  playback_events: ['payload'],
  import_runs: ['counters'],
  import_issues: [],
};

/** Lecture des tables pour l'export JSONL, ligne par ligne (flux : la mémoire reste constante). */
export class BackupExportRepository {
  constructor(private readonly db: Db) {}

  /** Version du schéma : dernière migration appliquée. */
  async schemaVersion(): Promise<string | null> {
    const result = await sql<{ name: string }>`SELECT name FROM kysely_migration ORDER BY name DESC LIMIT 1`.execute(this.db);
    return result.rows[0]?.name ?? null;
  }

  async *rows(table: ExportTable): AsyncGenerator<Record<string, unknown>> {
    const jsonColumns = JSON_COLUMNS[table];
    // Le nom de table vient de la liste fixe ci-dessus, jamais d'une saisie.
    for await (const row of this.db.selectFrom(table).selectAll().stream(500)) {
      const record: Record<string, unknown> = { ...(row as Record<string, unknown>) };
      for (const column of jsonColumns) {
        const value = record[column];
        if (typeof value === 'string') record[column] = JSON.parse(value) as unknown;
      }
      yield record;
    }
  }
}
