import { sql, type Kysely } from 'kysely';
import { DEVICE_ID, JF_ID, TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/**
 * Catalogue Jellyfin : bibliothèques, utilisateurs, médias, fichiers, appareils.
 * Aucune suppression physique : les éléments disparus de Jellyfin sont archivés (archived_at).
 * L'audio est hors périmètre (décision D7) : type absent de l'énumération.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE libraries (
      id                 ${JF_ID} NOT NULL,
      name               VARCHAR(255) NOT NULL,
      collection_type    VARCHAR(50) NULL,
      primary_image_tag  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      is_tracked         TINYINT(1) NOT NULL DEFAULT 1,
      archived_at        DATETIME(3) NULL,
      first_seen_at      DATETIME(3) NOT NULL,
      last_synced_at     DATETIME(3) NOT NULL,
      PRIMARY KEY (id)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE users (
      id                   ${JF_ID} NOT NULL,
      name                 VARCHAR(255) NOT NULL,
      primary_image_tag    VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      is_administrator     TINYINT(1) NOT NULL DEFAULT 0,
      last_login_at        DATETIME(3) NULL,
      last_activity_at     DATETIME(3) NULL,
      excluded_from_stats  TINYINT(1) NOT NULL DEFAULT 0,
      archived_at          DATETIME(3) NULL,
      first_seen_at        DATETIME(3) NOT NULL,
      last_synced_at       DATETIME(3) NOT NULL,
      PRIMARY KEY (id)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE media_items (
      id                   ${JF_ID} NOT NULL,
      type                 ENUM('Movie','Series','Season','Episode','Other') NOT NULL,
      library_id           ${JF_ID} NULL,
      series_id            ${JF_ID} NULL,
      season_id            ${JF_ID} NULL,
      name                 VARCHAR(500) NOT NULL,
      sort_name            VARCHAR(500) NULL,
      index_number         INT NULL,
      parent_index_number  INT NULL,
      runtime_ticks        BIGINT UNSIGNED NULL,
      production_year      SMALLINT UNSIGNED NULL,
      premiere_date        DATETIME(3) NULL,
      end_date             DATETIME(3) NULL,
      date_created         DATETIME(3) NULL,
      community_rating     DECIMAL(6,3) NULL,
      official_rating      VARCHAR(50) NULL,
      status               VARCHAR(50) NULL,
      genres               JSON NULL,
      image_tags           JSON NULL,
      primary_blurhash     VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NULL,
      is_placeholder       TINYINT(1) NOT NULL DEFAULT 0,
      archived_at          DATETIME(3) NULL,
      first_seen_at        DATETIME(3) NOT NULL,
      last_synced_at       DATETIME(3) NOT NULL,
      PRIMARY KEY (id),
      KEY ix_media_items_library_type (library_id, type),
      KEY ix_media_items_series (series_id),
      KEY ix_media_items_season (season_id),
      KEY ix_media_items_type_created (type, date_created),
      CONSTRAINT fk_media_items_library FOREIGN KEY (library_id) REFERENCES libraries (id),
      CONSTRAINT fk_media_items_series FOREIGN KEY (series_id) REFERENCES media_items (id),
      CONSTRAINT fk_media_items_season FOREIGN KEY (season_id) REFERENCES media_items (id)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE media_files (
      item_id         ${JF_ID} NOT NULL,
      path            TEXT NULL,
      size_bytes      BIGINT UNSIGNED NULL,
      bitrate         BIGINT UNSIGNED NULL,
      container       VARCHAR(50) NULL,
      media_streams   JSON NULL,
      last_synced_at  DATETIME(3) NOT NULL,
      PRIMARY KEY (item_id),
      CONSTRAINT fk_media_files_item FOREIGN KEY (item_id) REFERENCES media_items (id)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE devices (
      id             ${DEVICE_ID} NOT NULL,
      name           VARCHAR(255) NULL,
      client         VARCHAR(255) NULL,
      app_version    VARCHAR(100) NULL,
      first_seen_at  DATETIME(3) NOT NULL,
      last_seen_at   DATETIME(3) NOT NULL,
      PRIMARY KEY (id)
    ) ${TABLE_OPTIONS}`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['devices', 'media_files', 'media_items', 'users', 'libraries']);
}
