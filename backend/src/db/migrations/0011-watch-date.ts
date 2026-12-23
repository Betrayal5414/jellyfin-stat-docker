import { sql, type Kysely } from 'kysely';

/**
 * Date de référence d'un visionnage (28/11/2026) : début de sa première lecture ou fin de sa dernière,
 * selon le réglage `watchDate` des statistiques. Elle sert aux filtres par instant (`since`) et au
 * « dernier épisode » d'une série ; les colonnes `local_*` suivent la même date. Remplie avec le
 * début (la date utilisée jusque-là). La version des paramètres augmente : au démarrage, les
 * visionnages calculés avec l'ancienne version déclenchent la reconstruction, qui applique le
 * réglage (fin par défaut) sans intervention.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE stat_watches ADD COLUMN watched_at DATETIME(3) NULL AFTER last_ended_at`.execute(db);
  await sql`UPDATE stat_watches SET watched_at = first_started_at`.execute(db);
  await sql`ALTER TABLE stat_watches MODIFY watched_at DATETIME(3) NOT NULL`.execute(db);
  await sql`UPDATE app_settings
    SET value = JSON_SET(value, '$.version', COALESCE(CAST(JSON_VALUE(value, '$.version') AS INTEGER), 1) + 1)
    WHERE ${sql.ref('key')} = 'stats' AND JSON_VALID(value)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE stat_watches DROP COLUMN watched_at`.execute(db);
}
