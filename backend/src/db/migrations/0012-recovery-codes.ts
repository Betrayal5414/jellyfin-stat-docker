import { sql, type Kysely } from 'kysely';
import { TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/**
 * Codes de secours du compte de l'application (mot de passe oublié, 28/11/2026).
 * Dix codes à usage unique, tirés à la création du compte ou sur demande dans les paramètres ; seule
 * leur empreinte SHA-256 est stockée (60 bits d'aléa chacun : un hachage lent n'apporterait rien).
 * Un code utilisé garde sa ligne (`used_at`) ; une nouvelle série remplace l'ancienne.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE app_recovery_codes (
      id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
      code_hash   CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at  DATETIME(3) NOT NULL,
      used_at     DATETIME(3) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_app_recovery_codes_hash (code_hash)
    ) ${TABLE_OPTIONS}`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['app_recovery_codes']);
}
