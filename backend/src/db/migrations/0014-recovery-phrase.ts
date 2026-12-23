import { sql, type Kysely } from 'kysely';
import { TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/**
 * Phrase de secours du compte (01/12/2026), à la place des dix codes de secours (migration 0012) :
 * 12 mots tirés au hasard, dont seule l'empreinte SHA-256 est gardée sur la ligne du compte. Les
 * codes existants sont supprimés (choix de l'utilisateur) : une phrase est à générer dans
 * Paramètres → Compte après la mise à jour.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`ALTER TABLE app_account
      ADD COLUMN recovery_phrase_hash       CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER password_changed_at,
      ADD COLUMN recovery_phrase_created_at DATETIME(3) NULL AFTER recovery_phrase_hash`,
  ]);
  await dropTables(db, ['app_recovery_codes']);
}

/** Retour arrière : la table des codes revient, vide (les codes supprimés ne reviennent pas). */
export async function down(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE app_recovery_codes (
      id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
      code_hash   CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at  DATETIME(3) NOT NULL,
      used_at     DATETIME(3) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_app_recovery_codes_hash (code_hash)
    ) ${TABLE_OPTIONS}`,
    sql`ALTER TABLE app_account DROP COLUMN recovery_phrase_hash, DROP COLUMN recovery_phrase_created_at`,
  ]);
}
