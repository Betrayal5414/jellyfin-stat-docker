import type { ColumnType, Generated } from 'kysely';

/**
 * Types Kysely du schéma MariaDB (voir TECHNICAL_DOCUMENTATION.md §4 et db/migrations/).
 *
 * Conventions de lecture (mysql2) :
 * - DATETIME(3) → Date (UTC) ;
 * - TINYINT(1) → number (0 | 1) ;
 * - colonnes JSON (LONGTEXT sous MariaDB) → texte JSON, sérialisé/désérialisé par les repositories.
 */
export type JsonText = string;
export type Flag = number;

type AutoDate = ColumnType<Date, Date | undefined, Date>;

export type MediaSource = 'websocket' | 'polling' | 'activity_log' | 'jellystat_import' | 'demo';
export type MediaItemType = 'Movie' | 'Series' | 'Season' | 'Episode' | 'Other';
export type SessionState = 'active' | 'paused' | 'ended' | 'interrupted';
export type SessionEndReason = 'stopped' | 'item_changed' | 'session_lost' | 'backend_restart' | 'imported';
export type PlaybackEventType =
  | 'start'
  | 'pause'
  | 'resume'
  | 'progress'
  | 'stop'
  | 'item_change'
  | 'stream_change'
  | 'gap'
  | 'imported';

// --- Configuration et authentification -------------------------------------------------

export interface AppSettingsTable {
  key: string;
  value: JsonText;
  updated_at: AutoDate;
}

export interface AuthSessionsTable {
  id: Generated<number>;
  token_hash: string;
  user_id: string;
  user_name: string;
  auth_source: 'jellyfin' | 'local';
  created_at: Date;
  expires_at: Date;
  last_seen_at: Date;
  revoked_at: Date | null;
  ip: string | null;
  user_agent: string | null;
}

/** Le compte unique de l'application (une seule ligne, `id = 1`). */
export interface AppAccountTable {
  id: ColumnType<number, number | undefined, never>;
  username: string;
  password_hash: string;
  created_at: Date;
  password_changed_at: Date;
  /** Empreinte SHA-256 de la phrase de secours (migration 0014) ; `null` : aucune phrase. */
  recovery_phrase_hash: ColumnType<string | null, string | null | undefined, string | null>;
  recovery_phrase_created_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
}

// --- Catalogue -----------------------------------------------------------------------------

export interface LibrariesTable {
  id: string;
  name: string;
  collection_type: string | null;
  primary_image_tag: string | null;
  is_tracked: ColumnType<Flag, Flag | undefined, Flag>;
  archived_at: Date | null;
  first_seen_at: Date;
  last_synced_at: Date;
}

export interface UsersTable {
  id: string;
  name: string;
  primary_image_tag: string | null;
  is_administrator: ColumnType<Flag, Flag | undefined, Flag>;
  last_login_at: Date | null;
  last_activity_at: Date | null;
  excluded_from_stats: ColumnType<Flag, Flag | undefined, Flag>;
  archived_at: Date | null;
  first_seen_at: Date;
  last_synced_at: Date;
}

export interface MediaItemsTable {
  id: string;
  type: MediaItemType;
  library_id: string | null;
  series_id: string | null;
  season_id: string | null;
  name: string;
  sort_name: string | null;
  index_number: number | null;
  parent_index_number: number | null;
  runtime_ticks: number | null;
  production_year: number | null;
  premiere_date: Date | null;
  end_date: Date | null;
  date_created: Date | null;
  community_rating: number | null;
  official_rating: string | null;
  status: string | null;
  genres: JsonText | null;
  image_tags: JsonText | null;
  primary_blurhash: string | null;
  /** Identifiants des bases de métadonnées (`ProviderIds` de Jellyfin ; migration 0013). */
  imdb_id: ColumnType<string | null, string | null | undefined, string | null>;
  tmdb_id: ColumnType<string | null, string | null | undefined, string | null>;
  tvdb_id: ColumnType<string | null, string | null | undefined, string | null>;
  is_placeholder: ColumnType<Flag, Flag | undefined, Flag>;
  archived_at: Date | null;
  /** Fiche archivée : celle qui la remplace, où ses lectures ont été déplacées (migration 0013). */
  replaced_by: ColumnType<string | null, string | null | undefined, string | null>;
  first_seen_at: Date;
  last_synced_at: Date;
}

export interface MediaFilesTable {
  item_id: string;
  path: string | null;
  size_bytes: number | null;
  bitrate: number | null;
  container: string | null;
  media_streams: JsonText | null;
  last_synced_at: Date;
}

export interface DevicesTable {
  id: string;
  name: string | null;
  client: string | null;
  app_version: string | null;
  first_seen_at: Date;
  last_seen_at: Date;
}

// --- Lectures ------------------------------------------------------------------------------

export interface PlaybackSessionsTable {
  id: Generated<number>;
  uid: string;
  source: MediaSource;
  legacy_id: string | null;
  jellyfin_session_id: string | null;
  user_id: string;
  item_id: string;
  series_id: string | null;
  season_id: string | null;
  library_id: string | null;
  device_id: string | null;
  client: string | null;
  app_version: string | null;
  remote_endpoint: string | null;
  play_method: string | null;
  transcode_info: JsonText | null;
  media_streams: JsonText | null;
  started_at: Date;
  ended_at: Date | null;
  last_event_at: Date;
  state: SessionState;
  end_reason: SessionEndReason | null;
  play_duration_ms: ColumnType<number, number | undefined, number>;
  pause_duration_ms: ColumnType<number, number | undefined, number>;
  start_position_ticks: number | null;
  end_position_ticks: number | null;
  max_position_ticks: number | null;
  runtime_ticks: number | null;
  is_estimated: ColumnType<Flag, Flag | undefined, Flag>;
  has_gap: ColumnType<Flag, Flag | undefined, Flag>;
  /** Lecture masquée par l'administrateur (hors statistiques, cachée par défaut dans l'historique). */
  hidden_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  created_at: AutoDate;
  updated_at: AutoDate;
}

export interface PlaybackEventsTable {
  id: Generated<number>;
  event_uid: string;
  session_id: number | null;
  type: PlaybackEventType;
  source: MediaSource;
  occurred_at: Date;
  received_at: Date;
  jellyfin_session_id: string | null;
  user_id: string | null;
  item_id: string | null;
  device_id: string | null;
  position_ticks: number | null;
  is_paused: Flag | null;
  play_method: string | null;
  payload: JsonText | null;
}

// --- Statistiques (données dérivées, reconstructibles) ----------------------------------

export interface StatWatchesTable {
  id: Generated<number>;
  user_id: string;
  item_id: string;
  series_id: string | null;
  library_id: string | null;
  media_type: string;
  first_started_at: Date;
  last_ended_at: Date | null;
  /** Date de référence (réglage `watchDate` : début ou fin), comme les colonnes `local_*` (migration 0011). */
  watched_at: Date;
  session_count: number;
  total_play_ms: number;
  max_completion: number | null;
  completion_estimated: Flag;
  is_counted: Flag;
  is_completed: Flag;
  /** Colonne DATE : écrite en texte `AAAA-MM-JJ` ; à relire avec DATE_FORMAT (jamais via Date, pour éviter tout fuseau). */
  local_date: ColumnType<Date, string, string>;
  local_week: string;
  local_month: string;
  local_year: number;
  local_hour: number;
  local_dow: number;
  settings_version: number;
}

export interface StatWatchSessionsTable {
  watch_id: number;
  session_id: number;
}

// --- Tâches, import, sauvegardes -----------------------------------------------------------

export type RunStatus = 'running' | 'success' | 'failed' | 'interrupted';

export interface SyncJobsTable {
  name: string;
  enabled: ColumnType<Flag, Flag | undefined, Flag>;
  interval_minutes: number;
  /** Heure locale (0 à 23) d'une tâche quotidienne à heure fixe ; `NULL` pour une tâche à intervalle. */
  daily_hour: ColumnType<number | null, number | null | undefined, number | null>;
  last_run_at: Date | null;
  next_run_at: Date | null;
  last_status: Exclude<RunStatus, 'running'> | null;
}

export interface SyncRunsTable {
  id: Generated<number>;
  job_name: string;
  trigger_type: 'schedule' | 'manual' | 'startup';
  started_at: Date;
  finished_at: Date | null;
  status: RunStatus;
  stats: JsonText | null;
  error: string | null;
}

export interface SyncStateTable {
  key: string;
  value: JsonText;
  updated_at: AutoDate;
}

export interface ImportRunsTable {
  id: Generated<number>;
  source: 'jellystat_jsonl';
  file_name: string;
  file_sha256: string;
  mode: 'dry_run' | 'apply';
  status: Exclude<RunStatus, 'interrupted'>;
  counters: JsonText | null;
  started_at: Date;
  finished_at: Date | null;
}

export interface ImportIssuesTable {
  id: Generated<number>;
  run_id: number;
  line_no: number | null;
  table_name: string | null;
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  excerpt: string | null;
}

export interface BackupRunsTable {
  id: Generated<number>;
  type: 'sql' | 'jsonl';
  file_name: string;
  size_bytes: number | null;
  status: Exclude<RunStatus, 'interrupted'>;
  error: string | null;
  created_at: Date;
  finished_at: Date | null;
}

export interface Database {
  app_settings: AppSettingsTable;
  auth_sessions: AuthSessionsTable;
  app_account: AppAccountTable;
  libraries: LibrariesTable;
  users: UsersTable;
  media_items: MediaItemsTable;
  media_files: MediaFilesTable;
  devices: DevicesTable;
  playback_sessions: PlaybackSessionsTable;
  playback_events: PlaybackEventsTable;
  stat_watches: StatWatchesTable;
  stat_watch_sessions: StatWatchSessionsTable;
  sync_jobs: SyncJobsTable;
  sync_runs: SyncRunsTable;
  sync_state: SyncStateTable;
  import_runs: ImportRunsTable;
  import_issues: ImportIssuesTable;
  backup_runs: BackupRunsTable;
}
