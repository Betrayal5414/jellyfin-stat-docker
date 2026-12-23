import { CompiledQuery, Kysely, MysqlDialect, sql } from 'kysely';
import { createPool } from 'mysql2';
import type { AppConfig } from '../config/env.js';
import type { Database } from './schema.js';

export type Db = Kysely<Database>;

/**
 * Connexion MariaDB (Kysely + mysql2).
 * - toutes les dates sont lues et écrites en UTC (`timezone: 'Z'` + `time_zone` de session) ;
 * - BIGINT renvoyés en nombre tant qu'ils restent sûrs (ticks, durées, identifiants) ;
 * - DECIMAL renvoyés en nombre ;
 * - colonnes JSON toujours renvoyées en texte (`jsonStrings`) : sans cette option, mysql2 les décode
 *   lui-même lorsque MariaDB annonce le format JSON. Le décodage reste explicite dans les repositories.
 */
export function createDatabase(config: AppConfig['db']): Db {
  const pool = createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.name,
    charset: 'utf8mb4',
    timezone: 'Z',
    supportBigNumbers: true,
    bigNumberStrings: false,
    decimalNumbers: true,
    jsonStrings: true,
    connectionLimit: 5,
    enableKeepAlive: true,
  });

  return new Kysely<Database>({
    dialect: new MysqlDialect({
      pool,
      onCreateConnection: async (connection) => {
        await connection.executeQuery(CompiledQuery.raw("SET time_zone = '+00:00'"));
      },
    }),
  });
}

/** Vérifie que la base répond. */
export async function pingDatabase(db: Db): Promise<boolean> {
  try {
    await sql`SELECT 1`.execute(db);
    return true;
  } catch {
    return false;
  }
}
