import type {
  UpdateInstallDto,
  UpdateInstallState,
  UpdateReleaseDto,
  UpdateStatusResponse,
  UpdatesUnavailableReason,
} from '@contracts';
import { createPublicKey, verify } from 'node:crypto';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { AppEnv, DataSource, DeployMode } from '../../config/env.js';
import { decryptSecret, encryptSecret } from '../../lib/crypto.js';
import type { Logger } from '../../lib/logger.js';
import type { SettingsStore } from '../settings/jellyfin-connection.js';
import type { GithubRelease, GithubReleasesClient } from './github-releases.js';
import { END_MARKER, INSTALL_ENTRY, type InstallLauncher } from './install-launcher.js';
import { isNewer, stripV } from './versions.js';
import { MessageError } from '../../lib/message-error.js';
import { SERVER_MESSAGES, serverMessage } from '../../http/messages.js';
import type { ApiMessageKey, ApiMessageParams } from '@contracts';

/** Dépôt et jeton (chiffré), saisis dans Paramètres → À propos. */
export const UPDATES_SETTINGS_KEY = 'updates.github';
/** Dernière vérification et dernière installation. */
export const UPDATES_STATE_KEY = 'updates.state';

export const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Taille maximale de l'archive (la même que pour le déploiement par SSH). */
const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024;
const MAX_SMALL_FILE_BYTES = 4 * 1024;
/** Une installation sans fin écrite au bout de ce délai est considérée comme échouée. */
const INSTALL_TIMEOUT_MS = 30 * 60_000;
const LOG_TAIL_LINES = 20;

const settingsSchema = z.object({ repository: z.string(), tokenEncrypted: z.string().optional(), updatedAt: z.string().optional() }).loose();

const releaseSchema = z.object({
  tag: z.string(),
  body: z.string(),
  publishedAt: z.string().nullable(),
  htmlUrl: z.string(),
  assets: z.array(z.object({ id: z.number(), name: z.string(), size: z.number() })),
});

const installSchema = z.object({
  state: z.enum(['downloading', 'verifying', 'installing', 'succeeded', 'failed']),
  tag: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  message: z.string().nullable(),
  messageKey: z.string().nullable().optional(),
  messageParams: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  exitCode: z.number().optional(),
  logTail: z.array(z.string()),
  log: z.string().nullable(),
});

const stateSchema = z
  .object({
    lastCheckAt: z.string().nullable().optional(),
    lastError: z.string().nullable().optional(),
    lastErrorKey: z.string().nullable().optional(),
    lastErrorParams: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    latest: releaseSchema.nullable().optional(),
    install: installSchema.nullable().optional(),
  })
  .loose();

type StoredState = z.infer<typeof stateSchema>;
type StoredInstall = z.infer<typeof installSchema>;

export type UpdateErrorCode = 'unavailable' | 'not_configured' | 'busy' | 'no_update' | 'not_installable';

export class UpdateError extends MessageError {
  constructor(
    readonly code: UpdateErrorCode,
    key: ApiMessageKey,
  ) {
    super(key);
    this.name = 'UpdateError';
  }
}

export interface UpdateServiceDeps {
  settings: SettingsStore;
  secretKey: Buffer;
  client: GithubReleasesClient;
  appEnv: AppEnv;
  dataSource: DataSource;
  /**
   * `docker` : image publique, mise à jour en téléchargeant la nouvelle image. Les versions se lisent dans
   * le dépôt public inscrit dans l'image, sans jeton ; rien ne s'installe depuis l'interface. `server` par défaut.
   */
  deployMode?: DeployMode;
  /** Dossier d'installation (`null` hors d'une installation). */
  appHome: string | null;
  /** Version en service (`0.8`). */
  currentVersion: string;
  /** Dépôt inscrit dans l'archive de la version installée ; prioritaire sur le dépôt saisi. */
  detectedRepository: string | null;
  /** Clé publique de signature (PEM) ; vide : installation impossible. */
  publicKeyPem: string;
  launcher: InstallLauncher;
  logger: Logger;
  now?: () => Date;
  /** Intervalle des vérifications automatiques (6 h par défaut). */
  checkIntervalMs?: number;
  /** Délai de la première vérification après le démarrage (1 min par défaut). */
  firstCheckDelayMs?: number;
  /** Intervalle de relecture du journal pendant une installation (5 s par défaut). */
  watchIntervalMs?: number;
}

/** Clé et valeurs d'un message enregistré, sous les noms de champ du DTO (rien si l'état est ancien, sans clé). */
function messageFields<K extends string, P extends string>(key: string | null | undefined, params: ApiMessageParams | undefined, keyField: K, paramsField: P) {
  if (!key || !(key in SERVER_MESSAGES)) return {};
  return { [keyField]: key as ApiMessageKey, ...(params ? { [paramsField]: params } : {}) } as { [F in K]?: ApiMessageKey } & { [F in P]?: ApiMessageParams };
}

/** Noms des fichiers joints à une Release par GitHub Actions (deploy.yml). */
export function releaseAssetNames(tag: string) {
  const archive = `release-${tag}.tar.gz`;
  return { archive, checksum: `${archive}.sha256`, signature: `${archive}.sha256.sig` };
}

/** Message d'un code de sortie de `ssh-entry.sh` ou `install-release.sh` (clé traduite par l'interface). */
export function exitMessageKey(code: number): { key: ApiMessageKey; params?: ApiMessageParams } {
  const known: Record<number, ApiMessageKey> = {
    0: 'install.done',
    3: 'install.alreadyRunning',
    4: 'install.versionPresent',
    5: 'install.archiveMismatch',
    10: 'install.nodeMissing',
    11: 'install.sharedEnvMissing',
    12: 'install.nodeVersionMissing',
    20: 'install.rolledBack',
  };
  return known[code] ? { key: known[code] } : { key: 'install.failedWithCode', params: { code } };
}

/** Texte anglais d'un code de sortie (journaux). */
export function exitMessage(code: number): string {
  const { key, params } = exitMessageKey(code);
  return serverMessage(key, params);
}

/**
 * Mises à jour proposées par l'application (phase 27, décision D15) : lecture des Releases GitHub du
 * dépôt, vérification de la signature et de l'empreinte de l'archive, puis installation par le script
 * habituel (`bin/ssh-entry.sh`) lancé dans une unité systemd à part, qui survit au redémarrage du service.
 */
export class UpdateService {
  private readonly now: () => Date;
  private checkTimer: NodeJS.Timeout | null = null;
  private firstTimer: NodeJS.Timeout | null = null;
  private watchTimer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;

  constructor(private readonly deps: UpdateServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  private unavailableReason(): UpdatesUnavailableReason | null {
    if (this.deps.dataSource === 'demo') return 'demo';
    if (this.isDocker) return 'docker';
    if (this.deps.appEnv !== 'production') return 'not_production';
    if (!this.deps.appHome) return 'install_not_found';
    if (!this.deps.publicKeyPem.trim()) return 'signing_key_missing';
    return null;
  }

  private get isDocker(): boolean {
    return this.deps.deployMode === 'docker';
  }

  private async readSettings() {
    const parsed = settingsSchema.safeParse(await this.deps.settings.get(UPDATES_SETTINGS_KEY));
    return parsed.success ? parsed.data : null;
  }

  private async readState(): Promise<StoredState> {
    const parsed = stateSchema.safeParse(await this.deps.settings.get(UPDATES_STATE_KEY));
    return parsed.success ? parsed.data : {};
  }

  private async writeState(change: Partial<StoredState>): Promise<void> {
    await this.deps.settings.set(UPDATES_STATE_KEY, { ...(await this.readState()), ...change });
  }

  private async setInstall(install: StoredInstall): Promise<void> {
    await this.writeState({ install });
  }

  async saveSettings(input: { repository?: string; token?: string }): Promise<void> {
    if (this.isDocker) throw new UpdateError('unavailable', 'updates.dockerNoSettings');
    const current = await this.readSettings();
    // Dépôt connu de la version installée : celui saisi n'est qu'un repli (versions sans cette information).
    const repository = input.repository ?? current?.repository ?? this.deps.detectedRepository ?? '';
    if (!this.deps.detectedRepository && !REPOSITORY_PATTERN.test(repository)) {
      throw new UpdateError('not_configured', 'updates.invalidRepository');
    }
    const tokenEncrypted = input.token ? encryptSecret(input.token, this.deps.secretKey) : current?.tokenEncrypted;
    await this.deps.settings.set(UPDATES_SETTINGS_KEY, {
      repository,
      ...(tokenEncrypted ? { tokenEncrypted } : {}),
      updatedAt: this.now().toISOString(),
    });
    // Nouveau dépôt ou nouveau jeton : la dernière vérification ne vaut plus.
    await this.writeState({ latest: null, lastError: null, lastErrorKey: null, lastErrorParams: undefined, lastCheckAt: null });
  }

  private repositoryOf(settings: { repository: string } | null): string | null {
    return this.deps.detectedRepository ?? (settings?.repository && REPOSITORY_PATTERN.test(settings.repository) ? settings.repository : null);
  }

  private async credentials(): Promise<{ repository: string; token: string }> {
    const settings = await this.readSettings();
    const repository = this.repositoryOf(settings);
    if (!repository || !settings?.tokenEncrypted) {
      throw new UpdateError('not_configured', 'updates.notConfigured');
    }
    try {
      return { repository, token: decryptSecret(settings.tokenEncrypted, this.deps.secretKey) };
    } catch {
      throw new UpdateError('not_configured', 'updates.tokenUnreadable');
    }
  }

  /** Installation Docker : dépôt public inscrit dans l'image, lu sans jeton. */
  private publicRepository(): { repository: string; token: null } {
    if (!this.deps.detectedRepository) throw new UpdateError('not_configured', 'updates.unknownRepository');
    return { repository: this.deps.detectedRepository, token: null };
  }

  /** Interroge GitHub et garde la dernière Release. Les erreurs sont enregistrées, pas levées (sauf configuration absente). */
  async check(): Promise<void> {
    const { repository, token } = this.isDocker ? this.publicRepository() : await this.credentials();
    const checkedAt = this.now().toISOString();
    try {
      const latest = await this.deps.client.latest(repository, token);
      await this.writeState({ latest, lastCheckAt: checkedAt, lastError: null, lastErrorKey: null, lastErrorParams: undefined });
      if (latest && isNewer(latest.tag, this.deps.currentVersion)) {
        this.deps.logger.info({ version: stripV(latest.tag) }, 'new version available');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.deps.logger.warn({ err: error }, 'update check failed');
      const keyed = error instanceof MessageError ? { lastErrorKey: error.key, lastErrorParams: error.params } : { lastErrorKey: null, lastErrorParams: undefined };
      await this.writeState({ lastCheckAt: checkedAt, lastError: message, ...keyed });
    }
  }

  private toRelease(latest: GithubRelease): UpdateReleaseDto {
    const names = releaseAssetNames(latest.tag);
    const has = (name: string) => latest.assets.some((asset) => asset.name === name);
    return {
      tag: latest.tag,
      version: stripV(latest.tag),
      notes: latest.body,
      publishedAt: latest.publishedAt,
      url: latest.htmlUrl,
      installable: has(names.archive) && has(names.checksum) && has(names.signature),
    };
  }

  private toInstall(install: StoredInstall): UpdateInstallDto {
    return {
      state: install.state,
      version: stripV(install.tag),
      startedAt: install.startedAt,
      finishedAt: install.finishedAt,
      message: install.message,
      ...messageFields(install.messageKey, install.messageParams, 'messageKey', 'messageParams'),
      ...(install.exitCode === undefined ? {} : { exitCode: install.exitCode }),
      logTail: install.logTail,
    };
  }

  async status(): Promise<UpdateStatusResponse> {
    await this.reconcile();
    const [settings, state] = await Promise.all([this.readSettings(), this.readState()]);
    const latest = state.latest ? this.toRelease(state.latest) : null;
    const reason = this.unavailableReason();
    return {
      available: reason === null,
      unavailableReason: reason,
      currentVersion: this.deps.currentVersion,
      repository: this.repositoryOf(settings),
      repositoryDetected: this.deps.detectedRepository !== null,
      hasToken: Boolean(settings?.tokenEncrypted),
      lastCheckAt: state.lastCheckAt ?? null,
      lastError: state.lastError ?? null,
      ...messageFields(state.lastErrorKey, state.lastErrorParams, 'lastErrorKey', 'lastErrorParams'),
      latest,
      updateAvailable: latest !== null && isNewer(latest.tag, this.deps.currentVersion),
      install: state.install ? this.toInstall(state.install) : null,
    };
  }

  private isBusy(install: StoredInstall | null | undefined): boolean {
    return install !== null && install !== undefined && ['downloading', 'verifying', 'installing'].includes(install.state);
  }

  /**
   * Lance l'installation de la dernière version (le mot de passe est vérifié avant, par le contrôleur).
   * Téléchargement et contrôles se font en arrière-plan ; l'état se lit par `status()`.
   */
  async startInstall(): Promise<void> {
    const reason = this.unavailableReason();
    if (reason) throw new UpdateError('unavailable', 'updates.unavailable');
    const state = await this.readState();
    if (this.isBusy(state.install) || this.running) throw new UpdateError('busy', 'updates.busy');
    const latest = state.latest;
    if (!latest || !isNewer(latest.tag, this.deps.currentVersion)) throw new UpdateError('no_update', 'updates.noUpdate');
    if (!this.toRelease(latest).installable) throw new UpdateError('not_installable', 'updates.notInstallable');
    const credentials = await this.credentials();
    await this.setInstall({ state: 'downloading', tag: latest.tag, startedAt: this.now().toISOString(), finishedAt: null, message: null, logTail: [], log: null });
    this.running = this.runInstall(latest, credentials).finally(() => {
      this.running = null;
    });
  }

  private async fail(install: StoredInstall, failure: { key: ApiMessageKey; params?: ApiMessageParams; exitCode?: number }, logTail: string[] = []): Promise<void> {
    const message = serverMessage(failure.key, failure.params);
    this.deps.logger.warn({ version: install.tag, message }, 'update failed');
    await this.setInstall({
      ...install,
      state: 'failed',
      finishedAt: this.now().toISOString(),
      message,
      messageKey: failure.key,
      messageParams: failure.params,
      ...(failure.exitCode === undefined ? {} : { exitCode: failure.exitCode }),
      logTail,
    });
  }

  private async runInstall(latest: GithubRelease, { repository, token }: { repository: string; token: string }): Promise<void> {
    const appHome = this.deps.appHome!;
    const names = releaseAssetNames(latest.tag);
    const asset = (name: string) => latest.assets.find((entry) => entry.name === name)!;
    const dir = join(appHome, 'releases', '.downloads');
    let install: StoredInstall = { state: 'downloading', tag: latest.tag, startedAt: this.now().toISOString(), finishedAt: null, message: null, logTail: [], log: null };
    try {
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });

      // 1. Empreinte et signature : la signature porte sur le fichier d'empreinte.
      const checksum = await this.deps.client.fetchAsset(repository, token, asset(names.checksum).id, MAX_SMALL_FILE_BYTES);
      const signature = await this.deps.client.fetchAsset(repository, token, asset(names.signature).id, MAX_SMALL_FILE_BYTES);
      install = { ...install, state: 'verifying' };
      await this.setInstall(install);
      if (!verify(null, checksum, createPublicKey(this.deps.publicKeyPem), signature)) {
        await this.fail(install, { key: 'install.badSignature' });
        return;
      }
      const expected = /^([a-f0-9]{64})\s+\*?(\S+)\s*$/m.exec(checksum.toString('utf8'));
      if (!expected || expected[2] !== names.archive) {
        await this.fail(install, { key: 'install.checksumUnreadable' });
        return;
      }

      // 2. Archive, puis comparaison de son empreinte avec celle qui est signée.
      install = { ...install, state: 'downloading' };
      await this.setInstall(install);
      const archivePath = join(dir, names.archive);
      const downloaded = await this.deps.client.downloadAsset(repository, token, asset(names.archive).id, archivePath, MAX_ARCHIVE_BYTES);
      install = { ...install, state: 'verifying' };
      await this.setInstall(install);
      if (downloaded.sha256 !== expected[1]) {
        await this.fail(install, { key: 'install.checksumMismatch' });
        return;
      }

      // 3. Installation par le script habituel, dans une unité systemd à part.
      const log = join(dir, `installation-${latest.tag}.log`);
      install = { ...install, state: 'installing', log };
      await this.setInstall(install);
      this.deps.logger.info({ version: latest.tag }, 'update: installation started');
      await this.deps.launcher({ entry: join(appHome, INSTALL_ENTRY), tag: latest.tag, archive: archivePath, log });
      this.watch();
    } catch (error) {
      // Erreur connue (GitHub…) : sa clé, traduite par l'interface ; sinon le message tel quel.
      if (error instanceof MessageError) {
        await this.fail(install, { key: error.key, params: error.params });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      await this.fail(install, { key: 'install.failed', params: { reason: message } });
    }
  }

  /**
   * Relit le journal d'une installation en cours : réussie si la version en service est la version
   * visée, échouée si le script s'est terminé en erreur (ou trop longtemps sans fin).
   */
  async reconcile(): Promise<void> {
    const state = await this.readState();
    const install = state.install;
    if (!install || install.state !== 'installing') return;
    if (stripV(install.tag) === stripV(this.deps.currentVersion)) {
      await this.setInstall({ ...install, state: 'succeeded', finishedAt: this.now().toISOString(), message: exitMessage(0), messageKey: 'install.done', exitCode: 0, logTail: [] });
      this.deps.logger.info({ version: install.tag }, 'update installed');
      await this.cleanDownloads();
      return;
    }
    const text = install.log ? await readFile(install.log, 'utf8').catch(() => '') : '';
    const lines = text.split('\n').filter((line) => line.trim().length > 0);
    const end = lines.map((line) => new RegExp(`^${END_MARKER} (\\d+)$`).exec(line.trim())).find(Boolean);
    const tail = lines.filter((line) => !line.startsWith(END_MARKER)).slice(-LOG_TAIL_LINES);
    if (end) {
      const code = Number(end[1]);
      // Code 0 sans changement de version : le redémarrage est imminent, on attend la nouvelle version.
      if (code !== 0) await this.fail(install, { ...exitMessageKey(code), exitCode: code }, tail);
      return;
    }
    if (this.now().getTime() - new Date(install.startedAt).getTime() > INSTALL_TIMEOUT_MS) {
      await this.fail(install, { key: 'install.timeout' }, tail);
    }
  }

  private async cleanDownloads(): Promise<void> {
    if (!this.deps.appHome) return;
    const dir = join(this.deps.appHome, 'releases', '.downloads');
    // Le journal est gardé, l'archive est retirée (la version installée est dans releases/).
    const files = await readdir(dir).catch(() => []);
    await Promise.all(files.filter((file) => file.endsWith('.tar.gz')).map((file) => rm(join(dir, file), { force: true })));
  }

  private watch(): void {
    if (this.watchTimer) return;
    this.watchTimer = setInterval(() => {
      void this.reconcile()
        .then(async () => {
          const install = (await this.readState()).install;
          if (!install || install.state !== 'installing') this.stopWatch();
        })
        .catch((error: unknown) => this.deps.logger.warn({ err: error }, 'following the update failed'));
    }, this.deps.watchIntervalMs ?? 5_000);
    this.watchTimer.unref();
  }

  private stopWatch(): void {
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.watchTimer = null;
  }

  /** Au démarrage : relit une installation en cours, puis vérifie régulièrement (production seulement). */
  async start(): Promise<void> {
    await this.reconcile();
    const install = (await this.readState()).install;
    if (install?.state === 'installing') this.watch();
    if (this.deps.appEnv !== 'production' || this.deps.dataSource === 'demo') return;
    const run = () =>
      void this.check().catch((error: unknown) => {
        if (!(error instanceof UpdateError)) this.deps.logger.warn({ err: error }, 'update check failed');
      });
    this.firstTimer = setTimeout(run, this.deps.firstCheckDelayMs ?? 60_000);
    this.firstTimer.unref();
    this.checkTimer = setInterval(run, this.deps.checkIntervalMs ?? 6 * 60 * 60_000);
    this.checkTimer.unref();
  }

  async stop(): Promise<void> {
    if (this.firstTimer) clearTimeout(this.firstTimer);
    if (this.checkTimer) clearInterval(this.checkTimer);
    this.firstTimer = null;
    this.checkTimer = null;
    this.stopWatch();
    await this.running;
  }

  /** Pour les tests : attend la fin du téléchargement et des contrôles en cours. */
  async settled(): Promise<void> {
    await this.running;
  }

  /** État d'installation courant (tests et journaux). */
  async installState(): Promise<UpdateInstallState | null> {
    return (await this.readState()).install?.state ?? null;
  }
}
