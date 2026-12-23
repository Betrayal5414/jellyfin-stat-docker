import { sql, type Kysely, type RawBuilder } from 'kysely';

/**
 * Fragments SQL communs aux migrations. Le jeu de caractères et la collation sont fixés
 * explicitement pour ne pas dépendre de la configuration du serveur MariaDB.
 */
export const TABLE_OPTIONS = sql.raw('ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci');

/** Identifiant Jellyfin : 32 caractères hexadécimaux, comparaison exacte. */
export const JF_ID = sql.raw('CHAR(32) CHARACTER SET ascii COLLATE ascii_bin');

/** Identifiant d'appareil fourni par le client Jellyfin (format libre). */
export const DEVICE_ID = sql.raw('VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');

/** Identifiant technique court (clé de paramètre, nom de tâche…). */
export const ASCII_KEY = (length: number): RawBuilder<unknown> =>
  sql.raw(`VARCHAR(${length}) CHARACTER SET ascii COLLATE ascii_bin`);

export const SOURCE_ENUM = sql.raw(
  "ENUM('websocket','polling','activity_log','jellystat_import','demo')",
);

/** Exécute une liste d'instructions SQL, une par une (mysql2 n'accepte pas les requêtes multiples). */
export async function executeAll(db: Kysely<unknown>, statements: readonly RawBuilder<unknown>[]): Promise<void> {
  for (const statement of statements) {
    await statement.execute(db);
  }
}

export async function dropTables(db: Kysely<unknown>, tables: readonly string[]): Promise<void> {
  for (const table of tables) {
    await sql`DROP TABLE IF EXISTS ${sql.table(table)}`.execute(db);
  }
}
