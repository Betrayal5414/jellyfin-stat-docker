import { sql, type Kysely } from 'kysely';
import { JF_ID, TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/**
 * Visionnages statistiques : données DÉRIVÉES de playback_sessions, entièrement
 * reconstructibles (tâche stats_rebuild) lorsque les paramètres statistiques changent.
 * Leur reconstruction ne modifie jamais les sessions ni les événements bruts.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE stat_watches (
      id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id               ${JF_ID} NOT NULL,
      item_id               ${JF_ID} NOT NULL,
      series_id             ${JF_ID} NULL,
      library_id            ${JF_ID} NULL,
      media_type            VARCHAR(20) NOT NULL,
      first_started_at      DATETIME(3) NOT NULL,
      last_ended_at         DATETIME(3) NULL,
      session_count         INT UNSIGNED NOT NULL,
      total_play_ms         BIGINT UNSIGNED NOT NULL,
      max_completion        DECIMAL(8,4) NULL,
      completion_estimated  TINYINT(1) NOT NULL,
      is_counted            TINYINT(1) NOT NULL,
      is_completed          TINYINT(1) NOT NULL,
      local_date            DATE NOT NULL,
      local_week            CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      local_month           CHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      local_year            SMALLINT UNSIGNED NOT NULL,
      local_hour            TINYINT UNSIGNED NOT NULL,
      local_dow             TINYINT UNSIGNED NOT NULL,
      settings_version      INT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY ix_stat_watches_counted_date (is_counted, local_date),
      KEY ix_stat_watches_user_date (user_id, local_date),
      KEY ix_stat_watches_item (item_id),
      KEY ix_stat_watches_series_date (series_id, local_date),
      KEY ix_stat_watches_library_date (library_id, local_date),
      CONSTRAINT fk_stat_watches_user FOREIGN KEY (user_id) REFERENCES users (id),
      CONSTRAINT fk_stat_watches_item FOREIGN KEY (item_id) REFERENCES media_items (id),
      CONSTRAINT fk_stat_watches_series FOREIGN KEY (series_id) REFERENCES media_items (id),
      CONSTRAINT fk_stat_watches_library FOREIGN KEY (library_id) REFERENCES libraries (id),
      CONSTRAINT ck_stat_watches_hour CHECK (local_hour <= 23),
      CONSTRAINT ck_stat_watches_dow CHECK (local_dow BETWEEN 1 AND 7)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE stat_watch_sessions (
      watch_id    BIGINT UNSIGNED NOT NULL,
      session_id  BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (watch_id, session_id),
      UNIQUE KEY uq_stat_watch_sessions_session (session_id),
      CONSTRAINT fk_stat_watch_sessions_watch FOREIGN KEY (watch_id) REFERENCES stat_watches (id) ON DELETE CASCADE,
      CONSTRAINT fk_stat_watch_sessions_session FOREIGN KEY (session_id) REFERENCES playback_sessions (id)
    ) ${TABLE_OPTIONS}`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['stat_watch_sessions', 'stat_watches']);
}
