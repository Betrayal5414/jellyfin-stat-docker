import { sql, type Kysely } from 'kysely';
import { TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/**
 * Phase 13b (premier lancement) : la connexion ne passe plus par les comptes Jellyfin.
 * - `app_account` : **le** compte de l'application, créé par l'assistant de premier lancement.
 *   Une seule ligne possible (`id = 1`, contrainte CHECK) : deux créations simultanées ne peuvent
 *   pas aboutir toutes les deux. Seule l'empreinte scrypt du mot de passe est stockée ;
 * - les sessions de connexion encore ouvertes (comptes Jellyfin, compte de secours du .env) sont
 *   révoquées : ces comptes n'existent plus. Les lignes restent en base (rien n'est supprimé).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE app_account (
      id                   TINYINT UNSIGNED NOT NULL DEFAULT 1,
      username             VARCHAR(64) NOT NULL,
      password_hash        VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at           DATETIME(3) NOT NULL,
      password_changed_at  DATETIME(3) NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_app_account_single CHECK (id = 1)
    ) ${TABLE_OPTIONS}`,
    sql`UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE revoked_at IS NULL`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['app_account']);
}
