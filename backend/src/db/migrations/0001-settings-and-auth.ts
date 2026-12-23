import { sql, type Kysely } from 'kysely';
import { ASCII_KEY, TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/** Paramètres applicatifs et sessions de connexion. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE app_settings (
      \`key\`     ${ASCII_KEY(100)} NOT NULL,
      \`value\`   JSON NOT NULL,
      updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`key\`)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE auth_sessions (
      id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      token_hash    CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      user_id       ${ASCII_KEY(64)} NOT NULL,
      user_name     VARCHAR(255) NOT NULL,
      auth_source   ENUM('jellyfin','local') NOT NULL,
      created_at    DATETIME(3) NOT NULL,
      expires_at    DATETIME(3) NOT NULL,
      last_seen_at  DATETIME(3) NOT NULL,
      revoked_at    DATETIME(3) NULL,
      ip            VARCHAR(45) NULL,
      user_agent    VARCHAR(255) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_auth_sessions_token_hash (token_hash),
      KEY ix_auth_sessions_expires_at (expires_at)
    ) ${TABLE_OPTIONS}`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['auth_sessions', 'app_settings']);
}
