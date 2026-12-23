import { sql, type Kysely } from 'kysely';

/**
 * Phase 19 (paramètres) :
 * - `playback_sessions.hidden_at` : lecture **masquée** par l'administrateur (remplace la suppression
 *   de Jellystat : rien n'est supprimé). Une lecture masquée sort des statistiques et, par défaut,
 *   de l'historique ; elle redevient visible en annulant le masquage ;
 * - `sync_jobs.daily_hour` : heure locale (0 à 23) des tâches exécutées chaque jour à heure fixe
 *   (reconstruction des statistiques) ; `NULL` pour les tâches à intervalle.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE playback_sessions ADD COLUMN hidden_at DATETIME(3) NULL, ADD KEY ix_playback_sessions_hidden (hidden_at)`.execute(db);
  await sql`ALTER TABLE sync_jobs ADD COLUMN daily_hour TINYINT UNSIGNED NULL, ADD CONSTRAINT ck_sync_jobs_daily_hour CHECK (daily_hour IS NULL OR daily_hour <= 23)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE sync_jobs DROP CONSTRAINT ck_sync_jobs_daily_hour, DROP COLUMN daily_hour`.execute(db);
  await sql`ALTER TABLE playback_sessions DROP KEY ix_playback_sessions_hidden, DROP COLUMN hidden_at`.execute(db);
}
