import type { AppConfig } from './config/env.js';
import type { Db } from './db/database.js';
import { SessionCookie } from './http/session-cookie.js';
import type { JellyfinConnection, JellyfinHttpOptions } from './integrations/jellyfin/http-client.js';
import { RealtimeService, type RealtimeOptions } from './ingestion/realtime-service.js';
import { LiveSessionsService } from './services/live/live-sessions.js';
import { DemoClient } from './integrations/demo/demo-client.js';
import { JellyfinSessionSocket } from './integrations/jellyfin/session-socket.js';
import {
  BACKEND_JELLYFIN_IDENTITY,
  createJellyfinClient,
  createMediaServerClientProvider,
} from './integrations/media-server-factory.js';
import type { MediaServerClient } from './integrations/media-server.js';
import type { Logger } from './lib/logger.js';
import { AuthSessionRepository } from './repositories/auth-session.repository.js';
import { CatalogStubRepository } from './repositories/catalog-stub.repository.js';
import { CatalogRepository } from './repositories/catalog.repository.js';
import { MediaMergeRepository } from './repositories/media-merge.repository.js';
import { MediaMergeService } from './services/catalog/media-merge.js';
import { SyncRepository } from './repositories/sync.repository.js';
import { PlaybackSessionRepository } from './repositories/playback-session.repository.js';
import { PlaybackEventRepository } from './repositories/playback-event.repository.js';
import { SettingsRepository } from './repositories/settings.repository.js';
import { LocalStateRepository } from './repositories/local-state.repository.js';
import { HistoryImportFlag, HistoryImportService, IMPORTED_SETTING_KEYS } from './services/backups/history-import.js';
import { StatWatchRepository } from './repositories/stat-watch.repository.js';
import { StatsQueryRepository } from './repositories/stats-query.repository.js';
import { AccountRepository } from './repositories/account.repository.js';
import { AuthService } from './services/auth/auth.service.js';
import { RecoveryService } from './services/auth/recovery.service.js';
import { SetupService } from './services/auth/setup.service.js';
import { EventStore } from './services/events/event-store.js';
import { SessionBuilder } from './services/sessions/session-builder.js';
import { StatsQueryService } from './services/stats/stats-query.service.js';
import { StatsSettingsService } from './services/stats/stats-settings.js';
import { StatsUpdater, type StatsUpdaterOptions } from './services/stats/stats-updater.js';
import { ActivityReconciler } from './services/sync/activity-reconcile.js';
import { CatalogSync } from './services/sync/catalog-sync.js';
import { createJobs } from './services/sync/jobs.js';
import { JobScheduler, type SchedulerOptions } from './services/sync/scheduler.js';
import { LoginThrottle } from './services/auth/login-throttle.js';
import { JellyfinConnectionService } from './services/settings/jellyfin-connection.js';
import { ExclusionsService } from './services/settings/exclusions.js';
import { ExclusionRepository } from './repositories/exclusion.repository.js';
import { BackupExportRepository } from './repositories/backup-export.repository.js';
import { BackupRepository } from './repositories/backup.repository.js';
import { BackupService } from './services/backups/backup-service.js';
import { RestoreService } from './services/backups/restore-service.js';
import { MIGRATIONS, migrateToLatest } from './db/migrator.js';
import { BackupSettingsService } from './services/backups/backup-settings.js';
import { ImportService } from './services/imports/import-service.js';
import { ImportRepository } from './repositories/import.repository.js';
import { HttpGithubReleasesClient } from './services/updates/github-releases.js';
import { resolveAppHome, systemdInstallLauncher } from './services/updates/install-launcher.js';
import { RELEASE_PUBLIC_KEY_PEM } from './services/updates/release-key.js';
import { UpdateService, type UpdateServiceDeps } from './services/updates/update-service.js';
import { APP_VERSION, RELEASE_REPOSITORY } from './version.js';

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  db: Db;
  authService: AuthService;
  /** Assistant de premier lancement (code de configuration, création du compte). */
  setup: SetupService;
  recovery: RecoveryService;
  sessionCookie: SessionCookie;
  jellyfinConnection: JellyfinConnectionService;
  /** Crée un client Jellyfin pour une connexion donnée (test de connexion, synchronisation). */
  createJellyfinClient: (connection: JellyfinConnection) => MediaServerClient;
  /** Source de données active (Jellyfin ou démonstration) selon DATA_SOURCE. */
  getMediaServer: () => Promise<MediaServerClient>;
  playbackEvents: PlaybackEventRepository;
  /** Point d'entrée unique d'enregistrement des événements bruts. */
  eventStore: EventStore;
  playbackSessions: PlaybackSessionRepository;
  /** Reconstruction des sessions de lecture (initialisée par main.ts avant le suivi). */
  sessionBuilder: SessionBuilder;
  /** Suivi des lectures en temps réel (démarré par main.ts, jamais dans les tests sauf demande). */
  realtime: RealtimeService;
  /** Lectures en cours (dernier état du suivi en temps réel et sessions ouvertes). */
  liveSessions: LiveSessionsService;
  syncRepository: SyncRepository;
  /** Tâches de synchronisation planifiées (démarré par main.ts). */
  scheduler: JobScheduler;
  statsSettings: StatsSettingsService;
  statWatches: StatWatchRepository;
  /** Tenue à jour des statistiques (actualisation chaque minute, démarrée par main.ts). */
  statsUpdater: StatsUpdater;
  statsQuery: StatsQueryService;
  /** Exclusions des statistiques (utilisateurs, bibliothèques). */
  exclusions: ExclusionsService;
  /** Médias recréés par Jellyfin : rattachement automatique et fusion à la main. */
  mediaMerge: MediaMergeService;
  /** Sauvegardes SQL et JSONL (phase 21). */
  backups: BackupService;
  backupSettings: BackupSettingsService;
  /** Restauration d'une sauvegarde depuis l'interface (maintenance pendant l'opération). */
  restore: RestoreService;
  /** Reprise de l'historique d'une autre installation (dernière étape de l'assistant). */
  historyImport: HistoryImportService;
  /** Import Jellystat lancé depuis l'interface (phase 21b). */
  imports: ImportService;
  /** Mises à jour proposées par l'application (phase 27 ; vérifications démarrées par main.ts). */
  updates: UpdateService;
  /** Horloge (substituable dans les tests). */
  now: () => Date;
}

/** Points de substitution pour les tests (horloge, limitation, code de premier lancement…). */
export interface DependencyOverrides {
  /** Code de configuration du premier lancement imposé (sinon tiré au hasard). */
  setupCode?: string;
  jellyfinHttpOptions?: JellyfinHttpOptions;
  realtimeOptions?: Partial<RealtimeOptions>;
  schedulerOptions?: Partial<SchedulerOptions>;
  statsUpdaterOptions?: Partial<StatsUpdaterOptions>;
  throttle?: LoginThrottle;
  now?: () => Date;
  /** Mises à jour : client GitHub, lanceur, dossier d'installation, clé et version imposés. */
  updates?: Partial<Pick<UpdateServiceDeps, 'client' | 'launcher' | 'appHome' | 'publicKeyPem' | 'currentVersion' | 'appEnv' | 'detectedRepository'>>;
}

/** Racine de composition : seul endroit où les implémentations concrètes sont assemblées. */
export function buildDependencies(
  config: AppConfig,
  logger: Logger,
  db: Db,
  overrides: DependencyOverrides = {},
): AppDependencies {
  const settings = new SettingsRepository(db);
  const historyImportFlag = new HistoryImportFlag(settings);
  const jellyfinConnection = new JellyfinConnectionService(settings, config.security.secretKey, overrides.now);
  const accounts = new AccountRepository(db);
  // Une seule limitation des échecs pour la connexion, le changement de mot de passe et le code du premier lancement.
  const throttle = overrides.throttle ?? new LoginThrottle();
  const authService = new AuthService({
    sessions: new AuthSessionRepository(db),
    accounts,
    sessionTtlHours: config.security.sessionTtlHours,
    throttle,
    logger,
    ...(overrides.now ? { now: overrides.now } : {}),
  });
  const recovery = new RecoveryService({
    accounts,
    auth: authService,
    throttle,
    logger,
    ...(overrides.now ? { now: overrides.now } : {}),
  });
  const setup = new SetupService({
    accounts,
    connection: jellyfinConnection,
    auth: authService,
    recovery,
    historyImport: historyImportFlag,
    throttle,
    dataSource: config.dataSource,
    logger,
    ...(overrides.now ? { now: overrides.now } : {}),
    ...(overrides.setupCode !== undefined ? { fixedCode: overrides.setupCode } : {}),
  });

  const createClient = (connection: JellyfinConnection) => createJellyfinClient(connection, overrides.jellyfinHttpOptions);
  const playbackEvents = new PlaybackEventRepository(db);
  const eventStore = new EventStore(playbackEvents, logger, overrides.now ? { now: overrides.now } : {});
  const playbackSessions = new PlaybackSessionRepository(db);
  const catalogStubs = new CatalogStubRepository(db);
  const sessionBuilder = new SessionBuilder({
    sessions: playbackSessions,
    catalog: catalogStubs,
    logger,
    ...(overrides.now ? { now: overrides.now } : {}),
  });
  const realtime = new RealtimeService({
    dataSource: config.dataSource,
    getConnection: () => jellyfinConnection.getConnection(),
    createClient,
    createDemoClient: () => new DemoClient(overrides.now),
    createSocket: (connection, handlers) =>
      new JellyfinSessionSocket(connection, BACKEND_JELLYFIN_IDENTITY, handlers, logger),
    eventStore,
    sessionBuilder,
    logger,
    ...(overrides.now ? { now: overrides.now } : {}),
    ...(overrides.realtimeOptions ? { options: overrides.realtimeOptions } : {}),
  });

  const liveSessions = new LiveSessionsService(realtime, sessionBuilder, overrides.now);
  const now = overrides.now ?? (() => new Date());
  const getMediaServer = createMediaServerClientProvider(config.dataSource, () => jellyfinConnection.getConnection(), overrides.now);
  const syncRepository = new SyncRepository(db);
  const statsSettings = new StatsSettingsService(settings, logger);
  const statWatches = new StatWatchRepository(db);
  const backupSettings = new BackupSettingsService(settings, logger);
  const backups = new BackupService({
    directory: config.backupDir,
    target: { tools: config.backupTools, db: config.db },
    runs: new BackupRepository(db),
    exporter: new BackupExportRepository(db),
    settings: backupSettings,
    logger,
    now,
  });
  // Le planificateur est créé après le service (il en dépend) : la demande de reconstruction passe par lui.
  let requestStatsRebuild = (): void => undefined;
  const statsUpdater = new StatsUpdater({
    repository: statWatches,
    settings: statsSettings,
    logger,
    requestRebuild: () => requestStatsRebuild(),
    now: () => now().getTime(),
    ...(overrides.statsUpdaterOptions ? { options: overrides.statsUpdaterOptions } : {}),
  });
  const mediaMerge = new MediaMergeService(new MediaMergeRepository(db), logger);
  const scheduler = new JobScheduler(
    syncRepository,
    createJobs({
      dataSource: config.dataSource,
      getMediaServer,
      catalogSync: new CatalogSync(new CatalogRepository(db), logger, now),
      mediaMerge,
      reconciler: new ActivityReconciler({ sync: syncRepository, sessions: playbackSessions, catalog: catalogStubs, eventStore, logger, now }),
      sync: syncRepository,
      statsUpdater,
      statsSettings,
      backups,
      backupSettings,
      now,
    }),
    logger,
    overrides.schedulerOptions,
    now,
  );
  requestStatsRebuild = () => void scheduler.request('stats_rebuild', 'manual');
  const imports = new ImportService({ directory: config.importDir, db, runs: new ImportRepository(db), logger, now, refreshStats: () => statsUpdater.refreshPending() });

  const restore = new RestoreService({
    backups,
    target: { tools: config.backupTools, db: config.db },
    knownMigrations: Object.keys(MIGRATIONS),
    migrate: async () => {
      await migrateToLatest(db);
    },
    revokeSessions: async () => {
      await authService.revokeAllSessions();
    },
    rebuildStats: () => statsUpdater.rebuildAll(),
    localState: new LocalStateRepository(db, IMPORTED_SETTING_KEYS),
    // Seules les activités qui tournaient reprennent (aucune dans les tests).
    pause: async () => {
      const was = { scheduler: scheduler.isStarted, stats: statsUpdater.isStarted, realtime: realtime.isRunning };
      await scheduler.stop();
      await statsUpdater.stop();
      await realtime.stop();
      await eventStore.flushPending();
      return async () => {
        // Comme au démarrage (main.ts) : compte, sessions restées ouvertes, suivi, tâches, statistiques.
        await setup.initialize();
        await sessionBuilder.reload();
        realtime.forgetState();
        if (was.realtime) realtime.start();
        if (was.scheduler) await scheduler.start();
        if (was.stats) await statsUpdater.start();
      };
    },
    busyReason: async () => {
      if (imports.status()) return 'Un import Jellystat est en cours : attendez sa fin.';
      const job = (await scheduler.getStatus()).find((entry) => entry.name === 'backup');
      return job?.running || job?.queued ? 'Une sauvegarde est en cours : attendez sa fin.' : null;
    },
    logger,
    now,
  });

  const historyImport = new HistoryImportService({ flag: historyImportFlag, backups, restore, logger });

  const updates = new UpdateService({
    settings,
    secretKey: config.security.secretKey,
    client: overrides.updates?.client ?? new HttpGithubReleasesClient(),
    appEnv: overrides.updates?.appEnv ?? config.appEnv,
    deployMode: config.deployMode,
    dataSource: config.dataSource,
    appHome: overrides.updates?.appHome !== undefined ? overrides.updates.appHome : resolveAppHome(config.appHome),
    currentVersion: overrides.updates?.currentVersion ?? APP_VERSION,
    detectedRepository: overrides.updates?.detectedRepository !== undefined ? overrides.updates.detectedRepository : RELEASE_REPOSITORY,
    publicKeyPem: overrides.updates?.publicKeyPem ?? RELEASE_PUBLIC_KEY_PEM,
    launcher: overrides.updates?.launcher ?? systemdInstallLauncher,
    logger,
    now,
  });

  return {
    now,
    imports,
    updates,
    restore,
    historyImport,
    backups,
    backupSettings,
    exclusions: new ExclusionsService(new ExclusionRepository(db), statsSettings, () => requestStatsRebuild(), logger),
    statsSettings,
    statWatches,
    statsUpdater,
    mediaMerge,
    statsQuery: new StatsQueryService(new StatsQueryRepository(db), statsSettings, now),
    syncRepository,
    scheduler,
    playbackEvents,
    eventStore,
    playbackSessions,
    sessionBuilder,
    realtime,
    liveSessions,
    config,
    logger,
    db,
    authService,
    setup,
    recovery,
    sessionCookie: new SessionCookie(config.server.basePath, config.appEnv !== 'production' ? false : config.deployMode === 'docker' ? 'request' : true),
    jellyfinConnection,
    createJellyfinClient: createClient,
    getMediaServer,
  };
}
