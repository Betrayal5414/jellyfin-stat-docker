/**
 * Contrats de l'API REST partagés entre le frontend Angular et le backend.
 *
 * Règles :
 * - uniquement des types (aucun code exécuté) : les deux côtés les importent avec `import type` ;
 * - pour découper en plusieurs fichiers, utiliser des imports relatifs avec l'extension `.js`
 *   (compatible avec la résolution NodeNext du backend et la résolution bundler d'Angular).
 */

// --- Erreurs -------------------------------------------------------------------------------

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'PAYLOAD_TOO_LARGE'
  | 'CSRF_HEADER_MISSING'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_CURRENT_PASSWORD'
  | 'RECOVERY_PHRASE_INVALID'
  | 'TOO_MANY_ATTEMPTS'
  | 'SETUP_REQUIRED'
  | 'SETUP_ALREADY_DONE'
  | 'JELLYFIN_NOT_CONFIGURED'
  | 'JELLYFIN_UNAVAILABLE'
  | 'JELLYFIN_API_KEY_MISSING'
  | 'JELLYFIN_API_KEY_UNREADABLE'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RESTORE_CONFIRMATION_INVALID'
  | 'RESTORE_INCOMPATIBLE'
  | 'MAINTENANCE'
  | 'UPDATES_UNAVAILABLE'
  | 'INTERNAL_ERROR';

/** Clé d'un message d'erreur connu : l'interface l'affiche dans sa langue (texte anglais dans `message`). */
export type ApiMessageKey =
  | 'common.invalidData'
  | 'common.invalidJson'
  | 'common.payloadTooLarge'
  | 'common.internalError'
  | 'common.notFound'
  | 'common.unauthenticated'
  | 'common.csrfHeaderMissing'
  | 'common.maintenance'
  | 'common.emptyFile'
  | 'auth.tooManyAttempts'
  | 'auth.invalidCredentials'
  | 'auth.invalidCurrentPassword'
  | 'auth.recoveryPhraseInvalid'
  | 'auth.setupRequired'
  | 'setup.alreadyDone'
  | 'backups.busy'
  | 'backups.fileNotFound'
  | 'backups.notFound'
  | 'backups.writing'
  | 'backups.tooLarge'
  | 'backups.receiveFailed'
  | 'restore.busy'
  | 'restore.confirmationMismatch'
  | 'restore.notFound'
  | 'restore.importRunning'
  | 'restore.backupRunning'
  | 'restore.unreadable'
  | 'restore.notJellyfinStat'
  | 'restore.newerVersion'
  | 'restore.safetyBackupFailed'
  | 'restore.rollbackFailed'
  | 'historyImport.firstLaunchOnly'
  | 'historyImport.busy'
  | 'exclusions.unknownIds'
  | 'history.sessionNotFound'
  | 'history.sessionPlaying'
  | 'images.jellyfinUnavailable'
  | 'images.notFound'
  | 'imports.busy'
  | 'imports.uploadTooLarge'
  | 'imports.exportTooLarge'
  | 'imports.wrongContentType'
  | 'imports.notFound'
  | 'imports.unreadable'
  | 'imports.simulationUnavailable'
  | 'items.notFound'
  | 'items.seriesNotFound'
  | 'merge.targetNotFound'
  | 'merge.notMergeableType'
  | 'merge.stillInJellyfin'
  | 'merge.sameTypeRequired'
  | 'merge.targetMustExist'
  | 'jellyfin.notConfigured'
  | 'jellyfin.apiKeyMissing'
  | 'jellyfin.apiKeyRequired'
  | 'jellyfin.apiKeyUnreadable'
  | 'jellyfin.unreachable'
  | 'jellyfin.httpError'
  | 'jellyfin.apiKeyRejected'
  | 'jellyfin.notFound'
  | 'jellyfin.unexpectedStatus'
  | 'jellyfin.unreadableResponse'
  | 'jellyfin.unexpectedFormat'
  | 'jellyfin.imageTooLarge'
  | 'jellyfinTest.invalidApiKey'
  | 'jellyfinTest.unavailable'
  | 'jellyfinTest.unexpectedResponse'
  | 'stats.tooManyPeriods'
  | 'stats.fromAfterTo'
  | 'stats.sinceAfterEnd'
  | 'stats.previousFromAfterPreviousTo'
  | 'users.notFound'
  | 'libraries.notFound'
  | 'sync.jobBusy'
  | 'sync.unknownJob'
  | 'sync.dailyJobInterval'
  | 'sync.intervalOutOfRange'
  | 'sync.intervalJobHour'
  | 'sync.hourOutOfRange'
  | 'updates.dockerNoSettings'
  | 'updates.invalidRepository'
  | 'updates.notConfigured'
  | 'updates.tokenUnreadable'
  | 'updates.unknownRepository'
  | 'updates.unavailable'
  | 'updates.busy'
  | 'updates.noUpdate'
  | 'updates.notInstallable'
  | 'github.unauthorized'
  | 'github.rateLimited'
  | 'github.notFound'
  | 'github.unexpectedStatus'
  | 'github.unreachable'
  | 'github.noTag'
  | 'github.invalidRedirect'
  | 'github.assetTooLarge'
  | 'github.archiveTooLarge'
  | 'install.done'
  | 'install.alreadyRunning'
  | 'install.versionPresent'
  | 'install.archiveMismatch'
  | 'install.nodeMissing'
  | 'install.sharedEnvMissing'
  | 'install.nodeVersionMissing'
  | 'install.rolledBack'
  | 'install.failedWithCode'
  | 'install.badSignature'
  | 'install.checksumUnreadable'
  | 'install.checksumMismatch'
  | 'install.failed'
  | 'install.timeout'
  | 'jellyfinTest.unsupportedVersion'
  | 'realtime.stopped'
  | 'realtime.demo'
  | 'realtime.websocket'
  | 'realtime.pollingNoWebsocket'
  | 'realtime.pollingAfterFailures';

/** Valeurs insérées dans un message d'erreur (`{ minutes: 2 }`). */
export type ApiMessageParams = Record<string, string | number>;

/** Format unique des réponses d'erreur de l'API. */
export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    /** Texte en anglais ; l'interface préfère la traduction de `key` quand elle est présente. */
    message: string;
    /** Absente pour une erreur technique imprévue. */
    key?: ApiMessageKey;
    params?: ApiMessageParams;
    details?: unknown;
  };
}

// --- Système -------------------------------------------------------------------------------

export interface HealthResponse {
  status: 'ok';
}

export interface SystemInfoResponse {
  version: string;
  environment: 'development' | 'demo' | 'test' | 'production';
  dataSource: 'jellyfin' | 'demo';
  nodeVersion: string;
  uptimeSeconds: number;
  /** Date ISO 8601 (UTC) du démarrage du backend. */
  startedAt: string;
  database: {
    reachable: boolean;
    /** Version du serveur (ex. « 11.4.4-MariaDB ») ; `null` si la base est injoignable. */
    version: string | null;
    /** Place occupée par les tables (données et index), en octets ; `null` si inconnue. */
    sizeBytes: number | null;
  };
  /** Volume des données ; `null` si la base est injoignable. */
  counts: SystemCountsDto | null;
}

export interface SystemCountsDto {
  users: number;
  libraries: number;
  /** Films, séries, saisons et épisodes connus (supprimés de Jellyfin compris). */
  mediaItems: number;
  sessions: number;
  hiddenSessions: number;
  events: number;
  watches: number;
}

// --- Authentification ----------------------------------------------------------------------

/*
 * Protection CSRF : toute requête qui modifie des données (POST, PUT, PATCH, DELETE), y compris
 * la connexion, doit porter l'en-tête `X-Requested-With: jellyfin-stat`. Le cookie de session est
 * `HttpOnly; SameSite=Strict` : le frontend ne le manipule jamais.
 */

/** Le compte unique de l'application (créé par l'assistant de premier lancement). */
export interface AuthUser {
  id: string;
  name: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthSessionResponse {
  user: AuthUser;
  /** Date ISO 8601 (UTC). */
  expiresAt: string;
}

/** Changement du mot de passe du compte (`PUT /auth/password`, réponse 204). */
export interface ChangePasswordRequest {
  currentPassword: string;
  /** 12 caractères au moins. */
  newPassword: string;
}

// --- Mot de passe oublié : phrase de secours ----------------------------------------------

/** État de la phrase de secours (`GET /auth/recovery-phrase`) : jamais la phrase elle-même. */
export interface RecoveryPhraseStatus {
  /** `false` : aucune phrase (à générer dans Paramètres → Compte). */
  configured: boolean;
  /** Date ISO 8601 (UTC) de la phrase en cours ; `null` sans phrase. */
  createdAt: string | null;
}

/** Nouvelle phrase de secours (`POST /auth/recovery-phrase`) : l'ancienne ne sert plus. */
export interface RegenerateRecoveryPhraseRequest {
  currentPassword: string;
}

/** Phrase de secours en clair, montrée une seule fois : 12 mots, dans l'ordre. */
export interface RecoveryPhraseResponse {
  words: string[];
  /** Date ISO 8601 (UTC). */
  createdAt: string;
}

/**
 * Mot de passe oublié, première étape (`POST /auth/password-reset/verify`, route publique) : la phrase
 * est vérifiée (204), rien n'est modifié. Les échecs comptent dans la limite des essais.
 */
export interface VerifyRecoveryPhraseRequest {
  phrase: string;
}

/** Mot de passe oublié (`POST /auth/password-reset`, route publique). */
export interface ResetPasswordRequest {
  /**
   * Phrase de secours : 12 mots ; majuscules, accents et séparateurs ignorés, un mot peut être
   * abrégé à ses quatre premières lettres.
   */
  phrase: string;
  /** 12 caractères au moins. */
  newPassword: string;
}

/** Réinitialisation réussie : toutes les sessions sont fermées, puis une nouvelle est ouverte. */
export type ResetPasswordResponse = AuthSessionResponse;

// --- Premier lancement ---------------------------------------------------------------------

/** État de l'assistant de premier lancement (`GET /setup/status`, route publique). */
export interface SetupStatusResponse {
  /** `false` : l'assistant doit être suivi (création du compte). */
  accountCreated: boolean;
  /** Adresse et clé API Jellyfin enregistrées. */
  jellyfinConfigured: boolean;
  /** `false` en mode démonstration : l'étape Jellyfin peut être passée. */
  jellyfinRequired: boolean;
  /** Dernière étape encore à faire : reprendre (ou non) l'historique d'une autre installation. */
  historyImportPending: boolean;
}

/**
 * Création du compte (`POST /setup/account`, route publique, possible une seule fois : la première
 * personne qui ouvre l'application crée le compte). Réponse : session ouverte.
 */
export interface CreateAccountRequest {
  username: string;
  password: string;
}

/** Compte créé : session ouverte et phrase de secours (12 mots), montrée une seule fois. */
export interface CreateAccountResponse extends AuthSessionResponse {
  recoveryPhrase: string[];
}

// --- Historique : sessions de lecture ------------------------------------------------------

export type PlaybackSessionState = 'active' | 'paused' | 'ended' | 'interrupted';
export type PlaybackSessionEndReason = 'stopped' | 'item_changed' | 'session_lost' | 'backend_restart' | 'imported';

/**
 * Session de lecture reconstituée : une lecture continue d'un média (pauses comprises).
 * Toutes les sessions sont listées, même très courtes : les seuils statistiques ne s'appliquent pas ici.
 */
export interface PlaybackSessionDto {
  id: number;
  source: PlaybackEventSource;
  state: PlaybackSessionState;
  endReason: PlaybackSessionEndReason | null;
  /** `primaryImageTag` : étiquette de la photo dans Jellyfin (`null` : pas de photo). */
  user: { id: string; name: string; primaryImageTag: string | null };
  /**
   * `deleted` : média supprimé de Jellyfin (fiche archivée) ou connu seulement par l'historique
   * (fiche minimale de l'import Jellystat).
   */
  item: { id: string; name: string; type: string; indexNumber: number | null; parentIndexNumber: number | null; deleted: boolean };
  series: { id: string; name: string } | null;
  seasonId: string | null;
  libraryId: string | null;
  device: { id: string; name: string | null } | null;
  client: string | null;
  playMethod: string | null;
  /**
   * Détail du transcodage (dernière valeur reçue de Jellyfin), seulement pour une lecture
   * `Transcode` ou `DirectStream` ; `null` sinon, ou si Jellyfin ne l'a pas fourni (import sans détail,
   * rattrapage).
   */
  transcoding: TranscodingDto | null;
  /** Dates ISO 8601 (UTC). */
  startedAt: string;
  endedAt: string | null;
  lastEventAt: string;
  playDurationMs: number;
  pauseDurationMs: number;
  startPositionTicks: number | null;
  endPositionTicks: number | null;
  maxPositionTicks: number | null;
  runtimeTicks: number | null;
  /** Valeurs estimées (import Jellystat, rattrapage). */
  isEstimated: boolean;
  /** Une période n'a pas pu être observée (redémarrage du backend) : non comptée. */
  hasGap: boolean;
  /**
   * Visionnage de la session compté dans les statistiques : `false` = lecture courte (sous la durée
   * minimale) ; `null` = non rattachée (en cours, utilisateur exclu, bibliothèque non suivie, ou
   * pas encore calculée, ou lecture masquée).
   */
  counted: boolean | null;
  /** Date ISO 8601 du masquage ; `null` si la lecture est visible. Masquée : hors statistiques. */
  hiddenAt: string | null;
}

/** PATCH /history/:id : masquer une lecture ou la rendre visible (aucune donnée supprimée). */
export interface UpdateHistorySessionRequest {
  hidden: boolean;
}

export interface UpdateHistorySessionResponse {
  session: PlaybackSessionDto;
}

/** POST /history/hide : masquer plusieurs lectures ou les rendre visibles (aucune donnée supprimée). */
export interface HideHistorySessionsRequest {
  /** Identifiants des sessions (1 à 500). */
  ids: number[];
  hidden: boolean;
}

export interface HideHistorySessionsResponse {
  /** Sessions trouvées et traitées (les identifiants inconnus sont ignorés). */
  updated: number;
}

/** POST /history/delete : supprimer définitivement plusieurs lectures, avec leurs événements. */
export interface DeleteHistorySessionsRequest {
  /** Identifiants des sessions (1 à 500). */
  ids: number[];
}

export interface DeleteHistorySessionsResponse {
  deleted: number;
  /** Lectures non supprimées : en cours (ou en pause), ou inconnues. */
  skipped: number;
}

export interface HistoryListResponse {
  items: PlaybackSessionDto[];
  /** Nombre de sessions correspondant aux filtres, toutes pages confondues. */
  total: number;
}

/**
 * Visionnage de l'historique : lectures du même utilisateur sur le même média, regroupées comme dans
 * les statistiques (fenêtre de reprise, visionnage non terminé). Une lecture rattachée à aucun
 * visionnage (en cours, masquée, utilisateur exclu…) forme un visionnage à elle seule.
 */
export interface HistoryWatchDto {
  /** `w<id du visionnage>`, ou `s<id de la session>` pour une lecture seule. */
  key: string;
  watchId: number | null;
  /**
   * Visionnage terminé selon la règle des statistiques (≥ seuil, ou temps restant du générique) ;
   * `null` s'il n'est pas (encore) calculé : lecture en cours, masquée, utilisateur exclu…
   */
  completed: boolean | null;
  /** Part vue du visionnage selon les statistiques (0 à 1) ; `null` sans visionnage calculé ou sans durée connue. */
  completion: number | null;
  /**
   * `completion` est estimée : temps joué ÷ durée, pour les lectures sans position (import Jellystat,
   * rattrapage). Sinon c'est la position la plus avancée.
   */
  completionEstimated: boolean;
  /**
   * Date du visionnage selon le réglage `watchDate` des statistiques : début de la première lecture
   * affichée, ou fin de la dernière (lecture en cours : dernier événement). Sert à l'affichage et au tri.
   */
  watchedAt: string;
  /** Début de la première lecture affichée. */
  startedAt: string;
  /** Somme des durées des lectures affichées. */
  playDurationMs: number;
  /** Lectures qui correspondent aux filtres, de la plus ancienne à la plus récente. */
  sessions: PlaybackSessionDto[];
}

/** GET /history/watches : mêmes paramètres que GET /history, une ligne par visionnage. */
export interface HistoryWatchListResponse {
  items: HistoryWatchDto[];
  /** Nombre de visionnages correspondant aux filtres, toutes pages confondues. */
  total: number;
}

/** Valeurs présentes dans l'historique, pour proposer les filtres. */
export interface HistoryFiltersResponse {
  users: { id: string; name: string; primaryImageTag: string | null }[];
  clients: string[];
  playMethods: string[];
}

export interface HistoryDetailResponse {
  session: PlaybackSessionDto;
  /** Événements bruts de la session, dans l'ordre chronologique. */
  events: PlaybackEventDto[];
}

// --- Synchronisation périodique ------------------------------------------------------------

export type SyncJobName = 'catalog_full' | 'catalog_recent' | 'activity_reconcile' | 'stats_rebuild' | 'backup';
export type SyncRunStatus = 'running' | 'success' | 'failed' | 'interrupted';

export interface SyncJobDto {
  name: SyncJobName;
  label: string;
  enabled: boolean;
  /** `interval` : la tâche revient après `intervalMinutes` ; `daily` : chaque jour à `dailyHour` (heure locale). */
  schedule: 'interval' | 'daily';
  intervalMinutes: number;
  /** Bornes acceptées pour `intervalMinutes` (tâches à intervalle). */
  intervalBounds: { min: number; max: number };
  /** Heure locale (0 à 23) d'une tâche quotidienne, dans le fuseau des statistiques ; `null` sinon. */
  dailyHour: number | null;
  /** Dates ISO 8601 (UTC). */
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: Exclude<SyncRunStatus, 'running'> | null;
  running: boolean;
  queued: boolean;
}

export interface SyncStatusResponse {
  jobs: SyncJobDto[];
}

export interface SyncRunDto {
  id: number;
  jobName: SyncJobName;
  trigger: 'schedule' | 'manual' | 'startup';
  startedAt: string;
  finishedAt: string | null;
  status: SyncRunStatus;
  /** Compteurs de l'exécution (éléments synchronisés, archivés, sessions créées…). */
  stats: unknown;
  error: string | null;
}

export interface SyncRunListResponse {
  items: SyncRunDto[];
}

/** Réponse au lancement manuel d'une tâche (202 : acceptée, exécutée en arrière-plan). */
export interface SyncRunRequestResponse {
  accepted: true;
}

/**
 * PATCH /sync/jobs/:name : champs facultatifs, les autres sont conservés. `intervalMinutes` pour une
 * tâche à intervalle, `dailyHour` pour une tâche quotidienne. La prochaine exécution est recalculée.
 */
export interface UpdateSyncJobRequest {
  enabled?: boolean;
  intervalMinutes?: number;
  dailyHour?: number;
}

export interface UpdateSyncJobResponse {
  job: SyncJobDto;
}

// --- Sauvegardes (phase 21) ----------------------------------------------------------------

export type BackupFrequency = 'daily' | 'weekly' | 'monthly';

export interface BackupSettingsDto {
  /** `daily` : chaque nuit ; `weekly` : chaque lundi ; `monthly` : le 1er du mois. */
  frequency: BackupFrequency;
  /** Sauvegardes conservées (1 à 60) ; les plus anciennes sont supprimées. */
  retention: number;
}

export type BackupFormat = 'sql' | 'jsonl';

export interface BackupFileDto {
  fileName: string;
  sizeBytes: number;
}

/** Une sauvegarde présente sur le serveur : ses deux fichiers (l'un peut manquer). */
export interface BackupDto {
  /** Nom commun des fichiers, sans extension (`jellyfin-stat-<base>-<AAAAMMJJ-HHMMSS>[-avant-restauration|-importee|-avant-migration]`). */
  id: string;
  /** Date ISO 8601 (UTC), tirée du nom des fichiers. */
  createdAt: string;
  /** Sauvegarde de sécurité prise juste avant une restauration. */
  beforeRestore: boolean;
  /** Envoyée depuis une autre installation (assistant de premier lancement) ; date de réception. */
  imported: boolean;
  /** Prise au démarrage de l'image Docker, avant d'appliquer des migrations (SQL seul, jamais supprimée par la rotation). */
  beforeMigration: boolean;
  /** `sql` : toute la base, restaurable ; `jsonl` : données lisibles, non restaurable. */
  sql: BackupFileDto | null;
  jsonl: BackupFileDto | null;
}

/** Dernière sauvegarde en échec, si aucune n'a réussi depuis. */
export interface BackupFailureDto {
  /** Date ISO 8601 (UTC). */
  createdAt: string;
  error: string | null;
}

export type RestoreStep = 'safety_backup' | 'restore' | 'migrate' | 'stats' | 'rollback';

/** État de la dernière restauration lancée depuis l'interface (depuis le démarrage du backend). */
export interface RestoreStatusDto {
  state: 'running' | 'succeeded' | 'failed';
  /** Étape en cours, ou atteinte lors de l'échec ; `null` une fois réussie. */
  step: RestoreStep | null;
  /** Date de la sauvegarde restaurée (ISO 8601, UTC). */
  backupCreatedAt: string;
  startedAt: string;
  finishedAt: string | null;
  /** Échec : la sauvegarde de sécurité a été rechargée (base revenue à son état d'avant). */
  rolledBack: boolean;
}

/** Détail réservé au compte connecté : message d'erreur et sauvegarde de sécurité. */
export interface RestoreDetailDto extends RestoreStatusDto {
  error: string | null;
  /** Clé de l'erreur (traduite par l'interface) ; absente pour une erreur technique, affichée telle quelle. */
  errorKey?: ApiMessageKey;
  errorParams?: ApiMessageParams;
  /** Sauvegarde de sécurité prise avant la restauration (`null` si elle n'a pas pu être faite). */
  safetyBackupId: string | null;
}

/** GET /backups : réglages, état de la tâche `backup` et sauvegardes présentes, de la plus récente à la plus ancienne. */
export interface BackupListResponse {
  settings: BackupSettingsDto;
  job: SyncJobDto | null;
  items: BackupDto[];
  lastFailure: BackupFailureDto | null;
  /** Dernière restauration lancée depuis l'interface (`null` : aucune depuis le démarrage). */
  restore: RestoreDetailDto | null;
  /** Nom de la base, à recopier pour confirmer une restauration. */
  databaseName: string;
}

/** GET /setup/history-import : reprise de l'historique d'une autre installation. */
export interface HistoryImportStatusResponse {
  /** L'étape est encore proposée par l'assistant. */
  pending: boolean;
  /** Reprise en cours ou dernière reprise depuis le démarrage, avec son message d'erreur. */
  restore: RestoreDetailDto | null;
}

/** POST /backups/{id}/restore */
export interface RestoreBackupRequest {
  /** Nom de la base, recopié par l'utilisateur. */
  confirm: string;
}

/** GET /maintenance (public) : l'application est-elle indisponible (restauration en cours) ? */
export interface MaintenanceStatusDto {
  active: boolean;
  restore: RestoreStatusDto | null;
}

/** PUT /settings/backups : champs facultatifs. */
export type UpdateBackupSettingsRequest = Partial<BackupSettingsDto>;

export interface BackupSettingsResponse {
  settings: BackupSettingsDto;
}

// --- Paramètres : exclusions des statistiques ----------------------------------------------

export interface ExclusionUserDto {
  id: string;
  name: string;
  /** Étiquette de la photo de profil dans Jellyfin (`null` : pas de photo). */
  primaryImageTag: string | null;
  isAdministrator: boolean;
  /** Compte supprimé de Jellyfin. */
  archived: boolean;
  excluded: boolean;
}

/** Bibliothèque présente dans Jellyfin (les bibliothèques supprimées de Jellyfin ne sont pas listées). */
export interface ExclusionLibraryDto {
  id: string;
  name: string;
  collectionType: string | null;
  tracked: boolean;
  /** Faux : bibliothèque jamais parcourue (audio, livres, listes de lecture…, décision D7). */
  supported: boolean;
}

/** GET /settings/exclusions : tous les utilisateurs connus et les bibliothèques présentes dans Jellyfin, par nom. */
export interface ExclusionsResponse {
  users: ExclusionUserDto[];
  libraries: ExclusionLibraryDto[];
}

/** PUT /settings/exclusions : listes complètes (un identifiant absent est réintégré). */
export interface UpdateExclusionsRequest {
  excludedUserIds: string[];
  untrackedLibraryIds: string[];
}

export interface UpdateExclusionsResponse extends ExclusionsResponse {
  /** Vrai si quelque chose a changé : la reconstruction des statistiques est demandée. */
  rebuildRequested: boolean;
}

// --- Imports (Jellystat) -------------------------------------------------------------------

export interface ImportRunDto {
  id: number;
  source: 'jellystat_jsonl';
  fileName: string;
  mode: 'dry_run' | 'apply';
  status: 'running' | 'success' | 'failed';
  /** Dates ISO 8601 (UTC). */
  startedAt: string;
  finishedAt: string | null;
  /** Rapport : lignes lues, compteurs par table, fiches minimales, anomalies par code (`null` pendant l'import). */
  report: ImportReportDto | null;
  /** Simulation réussie dont le fichier est encore sur le serveur : l'import réel peut être lancé. */
  canApply: boolean;
}

/** Compteurs d'une table de l'export Jellystat. */
export interface ImportTableCountersDto {
  read: number;
  imported: number;
  /** Déjà en base (import précédent ou synchronisation). */
  existing: number;
  duplicates: number;
  /** Hors périmètre (audio, livres…, décision D7). */
  outOfScope: number;
  invalid: number;
  /** Lectures déjà couvertes par le suivi en direct (non importées, pas de double comptage). */
  overlapping: number;
}

export interface ImportReportDto {
  runId: number;
  mode: 'dry_run' | 'apply';
  file: { name: string; sha256: string; previousApplies: number };
  linesRead: number;
  invalidLines: number;
  /** Clés : tables de l'export (`jf_users`, `jf_playback_activity`…). */
  tables: Record<string, ImportTableCountersDto>;
  placeholders: { users: number; items: number };
  devicesCreated: number;
  eventsCreated: number;
  issuesByCode: Record<string, number>;
  durationMs: number;
}

/** Import en cours, lancé depuis l'interface. */
export interface CurrentImportDto {
  mode: 'dry_run' | 'apply';
  /** Empreinte SHA-256 du fichier, celle renvoyée par POST /imports. */
  sha256: string;
  fileName: string;
  linesRead: number;
  /** Lignes du fichier (avancement = linesRead / totalLines) ; `null` en tout début d'import. */
  totalLines: number | null;
  startedAt: string;
}

/** POST /imports : export reçu, simulation lancée en arrière-plan. */
export interface ImportUploadResponse {
  accepted: true;
  /** Empreinte SHA-256 de l'export décompressé. */
  sha256: string;
}

export interface ImportIssueDto {
  lineNo: number | null;
  table: string | null;
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
}

export interface ImportListResponse {
  items: ImportRunDto[];
  /** Import lancé depuis l'interface et en cours (`null` sinon). */
  current: CurrentImportDto | null;
}

export interface ImportDetailResponse {
  run: ImportRunDto;
  /** Anomalies (les 1 000 premières ; total par code dans `run.report.issuesByCode`). */
  issues: ImportIssueDto[];
}

// --- Suivi en temps réel -------------------------------------------------------------------

export interface LiveStatusResponse {
  realtime: {
    /** idle : inactif (non configuré, arrêté) ; websocket : abonnement Jellyfin ; polling : interrogation périodique. */
    mode: 'idle' | 'websocket' | 'polling';
    connected: boolean;
    activePlaybacks: number;
    lastSnapshotAt: string | null;
    lastError: string | null;
    /** Clé de la dernière erreur (traduite par l'interface) ; absente pour une erreur technique. */
    lastErrorKey?: ApiMessageKey;
    lastErrorParams?: ApiMessageParams;
    websocketFailures: number;
    /** Explication de l'état, en anglais ; l'interface préfère la traduction de `detailKey`. */
    detail: string | null;
    detailKey?: ApiMessageKey;
    detailParams?: ApiMessageParams;
  };
  events: {
    received: number;
    inserted: number;
    duplicates: number;
    rejected: number;
    pending: number;
    dropped: number;
    failedWrites: number;
    lastInsertedAt: string | null;
    lastError: { message: string; at: string } | null;
  };
}

/** Transcodage (Jellyfin `TranscodingInfo`) : lecture en cours ou enregistrée dans l'historique. */
export interface TranscodingDto {
  videoCodec: string | null;
  audioCodec: string | null;
  container: string | null;
  /** Débit produit, en bits par seconde. */
  bitrate: number | null;
  width: number | null;
  height: number | null;
  audioChannels: number | null;
  /** La vidéo, ou l'audio, est-elle transmise sans conversion ? */
  isVideoDirect: boolean | null;
  isAudioDirect: boolean | null;
  /** Accélération matérielle (`none`, `vaapi`, `qsv`, `nvenc`…). */
  hardwareAcceleration: string | null;
  /** Raisons données par Jellyfin (`ContainerNotSupported`, `VideoCodecNotSupported`…). */
  reasons: string[];
}

/** Lecture en cours, telle que Jellyfin la décrit à l'instant (GET /live/sessions). */
export interface LiveSessionDto {
  jellyfinSessionId: string;
  /** Session enregistrée correspondante (historique), si elle est déjà créée. */
  sessionId: number | null;
  state: 'playing' | 'paused';
  user: { id: string | null; name: string | null; primaryImageTag: string | null };
  item: {
    id: string;
    name: string;
    type: string;
    indexNumber: number | null;
    parentIndexNumber: number | null;
    productionYear: number | null;
    runtimeTicks: number | null;
    primaryImageTag: string | null;
    primaryBlurhash: string | null;
  };
  series: { id: string; name: string | null; primaryImageTag: string | null; primaryBlurhash: string | null } | null;
  device: { id: string | null; name: string | null; client: string | null; appVersion: string | null };
  positionTicks: number | null;
  /** Début de la session enregistrée et temps réellement joué (pauses exclues), à l'instant. */
  startedAt: string | null;
  playDurationMs: number | null;
  /** `DirectPlay`, `DirectStream` ou `Transcode`. */
  playMethod: string | null;
  /** Libellés Jellyfin des pistes lues (ex. « 1080p H264 SDR », « Français - AAC - Stéréo »). */
  streams: { video: string | null; audio: string | null; subtitle: string | null };
  transcoding: TranscodingDto | null;
}

export interface LiveSessionsResponse {
  /** État du suivi : sans suivi actif, la liste peut être incomplète ou périmée. */
  realtime: Pick<LiveStatusResponse['realtime'], 'mode' | 'connected' | 'lastSnapshotAt' | 'detail' | 'detailKey' | 'detailParams'>;
  /** Lectures en cours, des plus récentes aux plus anciennes. */
  sessions: LiveSessionDto[];
}

// --- Événements bruts de lecture -----------------------------------------------------------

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

export type PlaybackEventSource = 'websocket' | 'polling' | 'activity_log' | 'jellystat_import' | 'demo';

/** Événement brut, tel qu'enregistré (jamais filtré). `payload` : données d'origine. */
export interface PlaybackEventDto {
  id: number;
  type: PlaybackEventType;
  source: PlaybackEventSource;
  /** Dates ISO 8601 (UTC). */
  occurredAt: string;
  receivedAt: string;
  sessionId: number | null;
  jellyfinSessionId: string | null;
  userId: string | null;
  itemId: string | null;
  deviceId: string | null;
  positionTicks: number | null;
  isPaused: boolean | null;
  playMethod: string | null;
  payload: unknown;
}

/** Liste du plus récent au plus ancien ; `nextCursor` à passer dans `before` pour la page suivante. */
export interface PlaybackEventListResponse {
  items: PlaybackEventDto[];
  nextCursor: number | null;
}

// --- Paramètres : connexion Jellyfin -------------------------------------------------------

/** Origine de la configuration : base (saisie dans l'application) ou aucune. */
export type JellyfinConnectionSource = 'database' | 'none';

/** La clé API n'est jamais renvoyée : seule sa présence est indiquée. */
export interface JellyfinSettingsResponse {
  url: string | null;
  hasApiKey: boolean;
  source: JellyfinConnectionSource;
  /** Date ISO 8601 de la dernière modification (configuration en base uniquement). */
  updatedAt: string | null;
}

/** `apiKey` facultative : absente, la clé déjà enregistrée est conservée. */
export interface UpdateJellyfinSettingsRequest {
  url: string;
  apiKey?: string;
}

/** Sans corps : teste la configuration enregistrée. Avec `url` seule : teste cette URL avec la clé enregistrée. */
export interface TestJellyfinConnectionRequest {
  url?: string;
  apiKey?: string;
}

export type JellyfinTestErrorCode =
  | 'JELLYFIN_INVALID_API_KEY'
  | 'JELLYFIN_UNAVAILABLE'
  | 'JELLYFIN_UNEXPECTED_RESPONSE'
  | 'JELLYFIN_NOT_CONFIGURED'
  | 'JELLYFIN_API_KEY_MISSING'
  | 'JELLYFIN_API_KEY_UNREADABLE';

export type JellyfinTestResponse =
  | {
      ok: true;
      latencyMs: number;
      server: { id: string; name: string; version: string };
      userCount: number;
      capabilities: { supported: boolean; sessionsWebSocket: boolean };
      /** En anglais ; `warningDetails` donne la clé de chacun, dans le même ordre. */
      warnings: string[];
      warningDetails?: { key: ApiMessageKey; params?: ApiMessageParams }[];
    }
  | { ok: false; error: { code: JellyfinTestErrorCode; message: string; key?: ApiMessageKey } };

// --- Statistiques (phase 10) ----------------------------------------------------------------

export type * from './stats.js';
export type * from './catalog.js';
export type * from './updates.js';
