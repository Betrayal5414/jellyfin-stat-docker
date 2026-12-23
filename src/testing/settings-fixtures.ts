import type {
  BackupListResponse,
  ImportListResponse,
  ImportReportDto,
  ExclusionsResponse,
  JellyfinSettingsResponse,
  LiveStatusResponse,
  StatsSettingsResponse,
  SyncJobDto,
  SyncRunListResponse,
  SyncStatusResponse,
  SystemInfoResponse,
} from '@contracts';

/** Données fictives de la page Paramètres. */

export const jellyfinSettings: JellyfinSettingsResponse = {
  url: 'http://127.0.0.1:8096/jellyfin',
  hasApiKey: true,
  source: 'database',
  updatedAt: '2026-11-23T10:00:00.000Z',
};

export const liveStatus: LiveStatusResponse = {
  realtime: { mode: 'websocket', connected: true, activePlaybacks: 0, lastSnapshotAt: '2026-11-24T10:00:00.000Z', lastError: null, websocketFailures: 0, detail: null },
  events: { received: 0, inserted: 0, duplicates: 0, rejected: 0, pending: 0, dropped: 0, failedWrites: 0, lastInsertedAt: null, lastError: null },
};

export function syncJob(overrides: Partial<SyncJobDto> = {}): SyncJobDto {
  return {
    name: 'catalog_recent',
    label: 'Catalogue : nouveautés et modifications',
    enabled: true,
    schedule: 'interval',
    intervalMinutes: 60,
    intervalBounds: { min: 5, max: 1440 },
    dailyHour: null,
    lastRunAt: '2026-11-24T09:00:00.000Z',
    nextRunAt: '2026-11-24T10:00:00.000Z',
    lastStatus: 'success',
    running: false,
    queued: false,
    ...overrides,
  };
}

export const syncStatus: SyncStatusResponse = {
  jobs: [
    syncJob(),
    syncJob({ name: 'stats_rebuild', label: 'Reconstruction des statistiques', schedule: 'daily', intervalMinutes: 1440, dailyHour: 4, intervalBounds: { min: 5, max: 10080 } }),
  ],
};

export const syncRuns: SyncRunListResponse = {
  items: [
    { id: 2, jobName: 'catalog_recent', trigger: 'schedule', startedAt: '2026-11-24T09:00:00.000Z', finishedAt: '2026-11-24T09:01:20.000Z', status: 'success', stats: { users: 2 }, error: null },
    { id: 1, jobName: 'stats_rebuild', trigger: 'manual', startedAt: '2026-11-24T08:00:00.000Z', finishedAt: '2026-11-24T08:00:01.000Z', status: 'failed', stats: null, error: 'base indisponible' },
  ],
};

export const backupList: BackupListResponse = {
  settings: { frequency: 'daily', retention: 5 },
  job: syncJob({ name: 'backup', label: 'Sauvegarde de la base', schedule: 'daily', dailyHour: 3, intervalMinutes: 1440, nextRunAt: '2026-11-25T02:00:00.000Z' }),
  items: [
    {
      id: 'jellyfin-stat-jellyfin_stat-20261124-020000',
      createdAt: '2026-11-24T02:00:00.000Z',
      beforeRestore: false,
      imported: false,
      beforeMigration: false,
      sql: { fileName: 'jellyfin-stat-jellyfin_stat-20261124-020000.sql.gz', sizeBytes: 5_242_880 },
      jsonl: { fileName: 'jellyfin-stat-jellyfin_stat-20261124-020000.jsonl.gz', sizeBytes: 4_194_304 },
    },
    {
      id: 'jellyfin-stat-jellyfin_stat-20261123-140000-avant-restauration',
      createdAt: '2026-11-23T14:00:00.000Z',
      beforeRestore: true,
      imported: false,
      beforeMigration: false,
      sql: null,
      jsonl: { fileName: 'jellyfin-stat-jellyfin_stat-20261123-140000-avant-restauration.jsonl.gz', sizeBytes: 1_048_576 },
    },
  ],
  lastFailure: null,
  restore: null,
  databaseName: 'jellyfin_stat',
};

export function importReport(overrides: Partial<ImportReportDto> = {}): ImportReportDto {
  return {
    runId: 2,
    mode: 'dry_run',
    file: { name: 'jellystat.jsonl', sha256: 'a'.repeat(64), previousApplies: 0 },
    linesRead: 15_875,
    invalidLines: 0,
    tables: {
      jf_users: { read: 15, imported: 15, existing: 0, duplicates: 0, outOfScope: 0, invalid: 0, overlapping: 0 },
      jf_playback_activity: { read: 4_294, imported: 4_290, existing: 0, duplicates: 0, outOfScope: 0, invalid: 0, overlapping: 4 },
    },
    placeholders: { users: 0, items: 12 },
    devicesCreated: 9,
    eventsCreated: 4_290,
    issuesByCode: { EPISODE_LISTED_TWICE: 6 },
    durationMs: 42_000,
    ...overrides,
  };
}

export const importList: ImportListResponse = {
  current: null,
  items: [
    { id: 2, source: 'jellystat_jsonl', fileName: 'jellystat.jsonl', mode: 'dry_run', status: 'success', startedAt: '2026-11-24T10:00:00.000Z', finishedAt: '2026-11-24T10:00:42.000Z', report: importReport(), canApply: true },
    { id: 1, source: 'jellystat_jsonl', fileName: 'ancien.jsonl', mode: 'apply', status: 'failed', startedAt: '2026-11-23T08:00:00.000Z', finishedAt: '2026-11-23T08:00:01.000Z', report: null, canApply: false },
  ],
};

export const statsSettings: StatsSettingsResponse = {
  settings: { minPlaySeconds: 30, completionPercent: 90, completionRemainingMinutes: 10, resumeWindowHours: 4, resumeMinPercent: 5, resumeMaxDays: 30, watchDate: 'end', timezone: 'Europe/Paris', version: 3 },
  state: { watchCount: 1234, outdatedCount: 0, pendingSessionCount: 0, rebuildRunning: false, rebuildQueued: false },
};

export const exclusions: ExclusionsResponse = {
  users: [
    { id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: 'photo', isAdministrator: true, archived: false, excluded: false },
    { id: 'b2'.padEnd(32, '0'), name: 'Test', primaryImageTag: null, isAdministrator: false, archived: false, excluded: true },
  ],
  libraries: [
    { id: 'a1'.padEnd(32, '0'), name: 'Films', collectionType: 'movies', tracked: true, supported: true },
    { id: 'a3'.padEnd(32, '0'), name: 'Livres', collectionType: 'books', tracked: true, supported: false },
  ],
};

export const systemInfo: SystemInfoResponse = {
  version: '0.1.0',
  environment: 'development',
  dataSource: 'jellyfin',
  nodeVersion: 'v26.0.0',
  uptimeSeconds: 3600,
  startedAt: '2026-11-24T09:00:00.000Z',
  database: { reachable: true, version: '11.4.4-MariaDB', sizeBytes: 52_428_800 },
  counts: { users: 15, libraries: 8, mediaItems: 4128, sessions: 4297, hiddenSessions: 2, events: 120_000, watches: 3811 },
};
