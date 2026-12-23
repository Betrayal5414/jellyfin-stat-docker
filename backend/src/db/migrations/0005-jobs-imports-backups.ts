import { sql, type Kysely } from 'kysely';
import { ASCII_KEY, TABLE_OPTIONS, dropTables, executeAll } from './sql-types.js';

/** Tâches planifiées, état de reprise, imports et sauvegardes. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`CREATE TABLE sync_jobs (
      name              ${ASCII_KEY(50)} NOT NULL,
      enabled           TINYINT(1) NOT NULL DEFAULT 1,
      interval_minutes  INT UNSIGNED NOT NULL,
      last_run_at       DATETIME(3) NULL,
      next_run_at       DATETIME(3) NULL,
      last_status       ENUM('success','failed','interrupted') NULL,
      PRIMARY KEY (name)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE sync_runs (
      id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      job_name      ${ASCII_KEY(50)} NOT NULL,
      trigger_type  ENUM('schedule','manual','startup') NOT NULL,
      started_at    DATETIME(3) NOT NULL,
      finished_at   DATETIME(3) NULL,
      status        ENUM('running','success','failed','interrupted') NOT NULL,
      stats         JSON NULL,
      error         TEXT NULL,
      PRIMARY KEY (id),
      KEY ix_sync_runs_job_started (job_name, started_at),
      KEY ix_sync_runs_status (status),
      CONSTRAINT fk_sync_runs_job FOREIGN KEY (job_name) REFERENCES sync_jobs (name)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE sync_state (
      \`key\`     ${ASCII_KEY(100)} NOT NULL,
      \`value\`   JSON NOT NULL,
      updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`key\`)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE import_runs (
      id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      source       ENUM('jellystat_jsonl') NOT NULL,
      file_name    VARCHAR(255) NOT NULL,
      file_sha256  CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      mode         ENUM('dry_run','apply') NOT NULL,
      status       ENUM('running','success','failed') NOT NULL,
      counters     JSON NULL,
      started_at   DATETIME(3) NOT NULL,
      finished_at  DATETIME(3) NULL,
      PRIMARY KEY (id),
      KEY ix_import_runs_file (file_sha256)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE import_issues (
      id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      run_id      BIGINT UNSIGNED NOT NULL,
      line_no     INT UNSIGNED NULL,
      table_name  VARCHAR(100) NULL,
      severity    ENUM('info','warning','error') NOT NULL,
      code        VARCHAR(50) NOT NULL,
      message     VARCHAR(1000) NOT NULL,
      excerpt     TEXT NULL,
      PRIMARY KEY (id),
      KEY ix_import_issues_run_severity (run_id, severity),
      CONSTRAINT fk_import_issues_run FOREIGN KEY (run_id) REFERENCES import_runs (id)
    ) ${TABLE_OPTIONS}`,

    sql`CREATE TABLE backup_runs (
      id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      type         ENUM('sql','jsonl') NOT NULL,
      file_name    VARCHAR(255) NOT NULL,
      size_bytes   BIGINT UNSIGNED NULL,
      status       ENUM('running','success','failed') NOT NULL,
      error        TEXT NULL,
      created_at   DATETIME(3) NOT NULL,
      finished_at  DATETIME(3) NULL,
      PRIMARY KEY (id)
    ) ${TABLE_OPTIONS}`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await dropTables(db, ['backup_runs', 'import_issues', 'import_runs', 'sync_state', 'sync_runs', 'sync_jobs']);
}
