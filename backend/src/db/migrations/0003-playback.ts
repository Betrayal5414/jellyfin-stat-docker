import { sql, type Kysely } from 'kysely';
import { DEVICE_ID, JF_ID, SOURCE_ENUM, TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/**
 * Lectures : sessions reconstituées et événements bruts.
 * Les événements bruts n'ont volontairement aucune clé étrangère vers le catalogue : ils sont
 * enregistrés immédiatement, sans filtre, même si l'utilisateur ou le média n'est pas encore synchronisé.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE playback_sessions (
      id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      uid                   CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source                ${SOURCE_ENUM} NOT NULL,
      legacy_id             VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      jellyfin_session_id   VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      user_id               ${JF_ID} NOT NULL,
      item_id               ${JF_ID} NOT NULL,
      series_id             ${JF_ID} NULL,
      season_id             ${JF_ID} NULL,
      library_id            ${JF_ID} NULL,
      device_id             ${DEVICE_ID} NULL,
      client                VARCHAR(255) NULL,
      app_version           VARCHAR(100) NULL,
      remote_endpoint       VARCHAR(255) NULL,
      play_method           VARCHAR(20) NULL,
      transcode_info        JSON NULL,
      media_streams         JSON NULL,
      started_at            DATETIME(3) NOT NULL,
      ended_at              DATETIME(3) NULL,
      last_event_at         DATETIME(3) NOT NULL,
      state                 ENUM('active','paused','ended','interrupted') NOT NULL,
      end_reason            ENUM('stopped','item_changed','session_lost','backend_restart','imported') NULL,
      play_duration_ms      BIGINT UNSIGNED NOT NULL DEFAULT 0,
      pause_duration_ms     BIGINT UNSIGNED NOT NULL DEFAULT 0,
      start_position_ticks  BIGINT UNSIGNED NULL,
      end_position_ticks    BIGINT UNSIGNED NULL,
      max_position_ticks    BIGINT UNSIGNED NULL,
      runtime_ticks         BIGINT UNSIGNED NULL,
      is_estimated          TINYINT(1) NOT NULL DEFAULT 0,
      has_gap               TINYINT(1) NOT NULL DEFAULT 0,
      created_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_playback_sessions_uid (uid),
      UNIQUE KEY uq_playback_sessions_legacy_id (legacy_id),
      KEY ix_playback_sessions_user_started (user_id, started_at),
      KEY ix_playback_sessions_item_started (item_id, started_at),
      KEY ix_playback_sessions_series_started (series_id, started_at),
      KEY ix_playback_sessions_library_started (library_id, started_at),
      KEY ix_playback_sessions_started (started_at),
      KEY ix_playback_sessions_state (state),
      KEY ix_playback_sessions_jf_session (jellyfin_session_id),
      CONSTRAINT fk_playback_sessions_user FOREIGN KEY (user_id) REFERENCES users (id),
      CONSTRAINT fk_playback_sessions_item FOREIGN KEY (item_id) REFERENCES media_items (id),
      CONSTRAINT fk_playback_sessions_series FOREIGN KEY (series_id) REFERENCES media_items (id),
      CONSTRAINT fk_playback_sessions_season FOREIGN KEY (season_id) REFERENCES media_items (id),
      CONSTRAINT fk_playback_sessions_library FOREIGN KEY (library_id) REFERENCES libraries (id),
      CONSTRAINT fk_playback_sessions_device FOREIGN KEY (device_id) REFERENCES devices (id),
      CONSTRAINT ck_playback_sessions_dates CHECK (ended_at IS NULL OR ended_at >= started_at)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE playback_events (
      id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_uid            CHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      session_id           BIGINT UNSIGNED NULL,
      type                 ENUM('start','pause','resume','progress','stop','item_change','stream_change','gap','imported') NOT NULL,
      source               ${SOURCE_ENUM} NOT NULL,
      occurred_at          DATETIME(3) NOT NULL,
      received_at          DATETIME(3) NOT NULL,
      jellyfin_session_id  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      user_id              ${JF_ID} NULL,
      item_id              ${JF_ID} NULL,
      device_id            ${DEVICE_ID} NULL,
      position_ticks       BIGINT UNSIGNED NULL,
      is_paused            TINYINT(1) NULL,
      play_method          VARCHAR(20) NULL,
      payload              JSON NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_playback_events_uid (event_uid),
      KEY ix_playback_events_session_occurred (session_id, occurred_at),
      KEY ix_playback_events_occurred (occurred_at),
      KEY ix_playback_events_user_occurred (user_id, occurred_at),
      CONSTRAINT fk_playback_events_session FOREIGN KEY (session_id) REFERENCES playback_sessions (id)
    ) ${TABLE_OPTIONS}`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['playback_events', 'playback_sessions']);
}
