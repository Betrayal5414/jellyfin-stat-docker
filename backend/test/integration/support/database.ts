import { sql } from 'kysely';
import { createDatabase, type Db } from '../../../src/db/database.js';
import { migrateToLatest } from '../../../src/db/migrator.js';
import { loadTestConfig } from './test-env.js';

export function createTestDatabase(): Db {
  return createDatabase(loadTestConfig().db);
}

/** Liste les tables de la base courante (triées en JavaScript : l'ordre SQL dépend de la collation). */
export async function listTables(db: Db): Promise<string[]> {
  const result = await sql<{ name: string }>`
    SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()
  `.execute(db);
  return result.rows.map((row) => row.name).sort();
}

/**
 * Supprime toutes les tables de la base de TEST puis applique les migrations.
 * Garde-fou supplémentaire : refuse toute base dont le nom ne finit pas par _test.
 */
export async function recreateTestSchema(db: Db): Promise<void> {
  const name = (await sql<{ name: string }>`SELECT DATABASE() AS name`.execute(db)).rows[0]?.name ?? '';
  if (!name.endsWith('_test')) {
    throw new Error(`Refus de réinitialiser la base « ${name} » : ce n'est pas une base de test.`);
  }
  await db.connection().execute(async (connection) => {
    await sql`SET FOREIGN_KEY_CHECKS = 0`.execute(connection);
    for (const table of await listTables(connection)) {
      await sql`DROP TABLE ${sql.table(table)}`.execute(connection);
    }
    await sql`SET FOREIGN_KEY_CHECKS = 1`.execute(connection);
  });
  await migrateToLatest(db);
}

/** Vide les tables modifiées par un fichier de tests (données uniquement). */
export async function truncate(db: Db, tables: readonly string[]): Promise<void> {
  await db.connection().execute(async (connection) => {
    await sql`SET FOREIGN_KEY_CHECKS = 0`.execute(connection);
    for (const table of tables) {
      await sql`TRUNCATE TABLE ${sql.table(table)}`.execute(connection);
    }
    await sql`SET FOREIGN_KEY_CHECKS = 1`.execute(connection);
  });
}
