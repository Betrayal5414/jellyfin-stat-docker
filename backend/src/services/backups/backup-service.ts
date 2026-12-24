import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { ByteLimit } from '../../lib/byte-limit.js';
import type { Logger } from '../../lib/logger.js';
import type { BackupExportRepository } from '../../repositories/backup-export.repository.js';
import { EXPORT_TABLES } from '../../repositories/backup-export.repository.js';
import type { BackupRepository, BackupType } from '../../repositories/backup.repository.js';
import { APP_NAME, APP_VERSION } from '../../version.js';
import type { BackupSettingsService } from './backup-settings.js';
import { runDump, type MariadbTarget } from './mariadb-tools.js';
import { MessageError } from '../../lib/message-error.js';

/**
 * Sauvegardes (phase 21), deux fichiers compressés (gzip) par sauvegarde, de même nom commun :
 * - **SQL** (`mariadb-dump`) : toute la base, restaurable (interface ou `npm run backup:restore`) ;
 * - **JSONL** : export applicatif lisible (une ligne d'en-tête, puis une ligne par enregistrement
 *   `{ "table", "row" }`), pour consulter ou réutiliser les données ailleurs. Non restaurable.
 * Un fichier est écrit sous un nom provisoire (`.part`) puis renommé : un fichier visible est complet.
 *
 * La liste est lue dans le dossier, pas dans la table `backup_runs` : une restauration remplace
 * cette table par celle de la sauvegarde, alors que les fichiers restent la référence. La table ne
 * sert plus qu'à retenir les échecs.
 * Après une sauvegarde réussie, seules les `retention` plus récentes sont gardées (une sauvegarde de
 * sécurité, prise avant une restauration, ne déclenche pas la rotation). Une sauvegarde envoyée
 * depuis une autre installation (`-importee`) n'est jamais supprimée par la rotation, ni celle prise
 * avant d'appliquer des migrations (`-avant-migration`, installation Docker : SQL seul).
 */

/** Fin du nom commun d'une sauvegarde de sécurité, prise juste avant une restauration. */
export const BEFORE_RESTORE_SUFFIX = '-avant-restauration';

/** Fin du nom commun d'une sauvegarde envoyée depuis une autre installation (assistant de premier lancement). */
export const IMPORTED_SUFFIX = '-importee';

/** Fin du nom commun d'une sauvegarde SQL prise juste avant d'appliquer des migrations (démarrage de l'image Docker). */
export const BEFORE_MIGRATION_SUFFIX = '-avant-migration';

/** Nom commun d'une sauvegarde (identifiant dans l'API) : base, date UTC, sauvegarde de sécurité, importée ou d'avant migration. */
export const BACKUP_ID_PATTERN = /^jellyfin-stat-[a-z0-9_]+-(\d{8})-(\d{6})(-avant-restauration|-importee|-avant-migration)?$/;

/** Noms des fichiers de sauvegarde : seuls ceux-là sont listés, téléchargés, restaurés ou supprimés. */
export const BACKUP_FILE_PATTERN = /^(jellyfin-stat-[a-z0-9_]+-\d{8}-\d{6}(?:-avant-restauration|-importee|-avant-migration)?)\.(sql|jsonl)\.gz$/;

/** Taille maximale d'une sauvegarde envoyée (fichier reçu, compressé ou non). */
export const MAX_RECEIVED_SQL_BYTES = 2 * 1024 * 1024 * 1024;

/** Fichier envoyé refusé : trop gros, vide ou envoi interrompu. Rien n'est gardé. */
export class BackupReceiveError extends MessageError {}

export interface BackupFile {
  fileName: string;
  sizeBytes: number;
}

export interface BackupEntry {
  id: string;
  createdAt: Date;
  beforeRestore: boolean;
  /** Envoyée depuis une autre installation : jamais supprimée par la rotation. */
  imported: boolean;
  /** Prise avant d'appliquer des migrations (SQL seul) : jamais supprimée par la rotation. */
  beforeMigration: boolean;
  sql: BackupFile | null;
  jsonl: BackupFile | null;
}

export interface BackupFileResult {
  type: BackupType;
  fileName: string;
  sizeBytes: number;
}

export interface BackupResult {
  /** Nom commun des fichiers produits. */
  id: string;
  files: BackupFileResult[];
  /** Fichiers supprimés par la rotation. */
  removed: string[];
}

export interface BackupRunOptions {
  /** Sauvegarde de sécurité avant une restauration : nom distinct, pas de rotation. */
  beforeRestore?: boolean;
}

export interface BackupServiceDependencies {
  directory: string;
  target: MariadbTarget;
  runs: BackupRepository;
  exporter: BackupExportRepository;
  settings: BackupSettingsService;
  logger: Logger;
  now: () => Date;
}

const EXTENSIONS: Record<BackupType, string> = { sql: 'sql.gz', jsonl: 'jsonl.gz' };

/** Le fichier commence-t-il par l'en-tête gzip ? */
async function isGzip(file: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(2), 0, 2, 0);
    return bytesRead === 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  } finally {
    await handle.close();
  }
}

/** « 20261124-031500 » en UTC : tri alphabétique = tri chronologique. */
function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

/**
 * Sauvegarde SQL seule, prise avant d'appliquer des migrations (démarrage de l'image Docker) :
 * `jellyfin-stat-<base>-<AAAAMMJJ-HHMMSS>-avant-migration.sql.gz`. Elle ne passe pas par la table
 * `backup_runs` ni par l'export JSONL, qui dépendent du schéma pas encore migré. Renvoie le nom du fichier ;
 * en cas d'échec, l'erreur remonte et aucun fichier ne reste.
 */
export async function writeSqlBackup(
  target: MariadbTarget,
  directory: string,
  now: Date,
  dump: (target: MariadbTarget, output: Writable) => Promise<void> = runDump,
): Promise<string> {
  const dir = path.resolve(directory);
  await mkdir(dir, { recursive: true });
  const fileName = `jellyfin-stat-${target.db.name.toLowerCase()}-${stamp(now)}${BEFORE_MIGRATION_SUFFIX}.${EXTENSIONS.sql}`;
  const final = path.join(dir, fileName);
  const partial = `${final}.part`;
  try {
    const gzip = createGzip();
    const done = pipeline(gzip, createWriteStream(partial, { mode: 0o600 }));
    try {
      await dump(target, gzip);
    } finally {
      gzip.end();
      await done;
    }
    await rename(partial, final);
    return fileName;
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

/** Date d'une sauvegarde d'après son nom commun (`null` si le nom n'en est pas un). */
export function backupDate(id: string): Date | null {
  const match = BACKUP_ID_PATTERN.exec(id);
  if (!match) return null;
  const [, day = '', time = ''] = match;
  const date = new Date(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Plus récente d'abord ; à date égale, la sauvegarde de sécurité après l'autre. */
function newestFirst(a: BackupEntry, b: BackupEntry): number {
  return b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id);
}

export class BackupService {
  readonly directory: string;

  constructor(private readonly deps: BackupServiceDependencies) {
    this.directory = path.resolve(deps.directory);
  }

  /** Nom de la base sauvegardée (à recopier pour confirmer une restauration). */
  get databaseName(): string {
    return this.deps.target.db.name;
  }

  /** Sauvegarde SQL puis JSONL, puis rotation. Échoue si l'un des deux formats échoue. */
  async run(signal?: AbortSignal, options: BackupRunOptions = {}): Promise<BackupResult> {
    await mkdir(this.directory, { recursive: true });
    // Une seule sauvegarde à la fois (file du planificateur) : une ligne « en cours » est orpheline.
    await this.deps.runs.failRunning(this.deps.now());
    const id = `jellyfin-stat-${this.deps.target.db.name.toLowerCase()}-${stamp(this.deps.now())}${options.beforeRestore ? BEFORE_RESTORE_SUFFIX : ''}`;
    const files: BackupFileResult[] = [];
    files.push(await this.write('sql', `${id}.${EXTENSIONS.sql}`, (out) => this.dumpSql(out, signal)));
    files.push(await this.write('jsonl', `${id}.${EXTENSIONS.jsonl}`, (out) => this.exportJsonl(out, signal)));
    const removed = options.beforeRestore ? [] : await this.rotate();
    this.deps.logger.info({ files: files.map((file) => file.fileName), removed: removed.length }, 'backup finished');
    return { id, files, removed };
  }

  /**
   * Enregistre une sauvegarde SQL envoyée depuis une autre installation, compressée (gzip) ou non :
   * elle rejoint la liste sous le nom `jellyfin-stat-<base>-<date de réception>-importee.sql.gz`
   * (sans fichier JSONL). Le contenu n'est pas vérifié ici (voir `migrationsOf`). Renvoie son nom commun.
   */
  async receiveSql(body: Readable): Promise<string> {
    await mkdir(this.directory, { recursive: true });
    const id = `jellyfin-stat-${this.deps.target.db.name.toLowerCase()}-${stamp(this.deps.now())}${IMPORTED_SUFFIX}`;
    const final = path.join(this.directory, `${id}.${EXTENSIONS.sql}`);
    const raw = `${final}.envoi.part`;
    const partial = `${final}.part`;
    try {
      const tooLarge = () => new BackupReceiveError('backups.tooLarge', { megabytes: Math.round(MAX_RECEIVED_SQL_BYTES / 1_048_576) });
      await pipeline(body, new ByteLimit(MAX_RECEIVED_SQL_BYTES, tooLarge), createWriteStream(raw, { mode: 0o600 }));
      if ((await stat(raw)).size === 0) throw new BackupReceiveError('common.emptyFile');
      // Fichier déjà compressé (en-tête gzip 1f 8b) : gardé tel quel ; sinon, compressé ici.
      if (await isGzip(raw)) await rename(raw, partial);
      else await pipeline(createReadStream(raw), createGzip(), createWriteStream(partial, { mode: 0o600 }));
      await rename(partial, final);
    } catch (error) {
      await rm(partial, { force: true });
      if (error instanceof BackupReceiveError) throw error;
      throw new BackupReceiveError('backups.receiveFailed', { reason: error instanceof Error ? error.message : String(error) }, { cause: error });
    } finally {
      await rm(raw, { force: true });
    }
    this.deps.logger.info({ id }, 'backup received from another installation');
    return id;
  }

  /** Sauvegardes présentes dans le dossier, de la plus récente à la plus ancienne. */
  async list(): Promise<BackupEntry[]> {
    const entries = new Map<string, BackupEntry>();
    for (const fileName of await this.presentFiles()) {
      const match = BACKUP_FILE_PATTERN.exec(fileName);
      const id = match?.[1];
      const createdAt = id ? backupDate(id) : null;
      if (!id || !createdAt) continue;
      let sizeBytes: number;
      try {
        const info = await stat(path.join(this.directory, fileName));
        if (!info.isFile()) continue;
        sizeBytes = info.size;
      } catch {
        continue; // supprimé entre-temps
      }
      const entry = entries.get(id) ?? {
        id,
        createdAt,
        beforeRestore: id.endsWith(BEFORE_RESTORE_SUFFIX),
        imported: id.endsWith(IMPORTED_SUFFIX),
        beforeMigration: id.endsWith(BEFORE_MIGRATION_SUFFIX),
        sql: null,
        jsonl: null,
      };
      entry[match[2] === 'sql' ? 'sql' : 'jsonl'] = { fileName, sizeBytes };
      entries.set(id, entry);
    }
    return [...entries.values()].sort(newestFirst);
  }

  /** Une sauvegarde présente (`null` si son nom est invalide ou si elle n'a plus aucun fichier). */
  async find(id: string): Promise<BackupEntry | null> {
    if (!BACKUP_ID_PATTERN.test(id)) return null;
    return (await this.list()).find((entry) => entry.id === id) ?? null;
  }

  /** Chemin du fichier d'un format d'une sauvegarde présente ; `null` sinon. */
  async fileOf(id: string, format: BackupType): Promise<{ path: string; fileName: string; sizeBytes: number } | null> {
    const file = (await this.find(id))?.[format];
    // Nom contrôlé (motif fixe) : jamais de fichier hors du dossier des sauvegardes.
    return file ? { path: path.join(this.directory, file.fileName), ...file } : null;
  }

  /**
   * Dernière sauvegarde en échec, si aucune sauvegarde présente n'est plus récente.
   * (Un échec du JSONL après un SQL réussi est donc signalé, la sauvegarde restant listée.)
   */
  async lastFailure(newest: BackupEntry | undefined): Promise<{ createdAt: Date; error: string | null } | null> {
    const failure = await this.deps.runs.latestFailure();
    if (!failure || (newest && failure.createdAt.getTime() < newest.createdAt.getTime())) return null;
    return { createdAt: failure.createdAt, error: failure.error };
  }

  /** Supprime les fichiers d'une sauvegarde et leurs lignes d'historique. `false` si elle n'existe pas. */
  async remove(id: string): Promise<boolean> {
    const entry = await this.find(id);
    if (!entry) return false;
    const fileNames = [entry.sql, entry.jsonl].filter((file) => file !== null).map((file) => file.fileName);
    for (const fileName of fileNames) await rm(path.join(this.directory, fileName), { force: true });
    await this.deps.runs.deleteByFileNames(fileNames);
    this.deps.logger.info({ id }, 'backup deleted');
    return true;
  }

  /** Après une restauration : retire la ligne « en cours » que la sauvegarde contenait d'elle-même. */
  async forgetRunning(): Promise<void> {
    await this.deps.runs.deleteRunning();
  }

  openRead(file: string): Readable {
    return createReadStream(file);
  }

  /** Flux décompressé du fichier SQL d'une sauvegarde. */
  openSql(file: string): Readable {
    return createReadStream(file).pipe(createGunzip());
  }

  /**
   * Migrations enregistrées dans le fichier SQL (table `kysely_migration` de la sauvegarde) ;
   * `null` si le fichier n'en contient pas (ce n'est pas une sauvegarde de l'application).
   */
  async migrationsOf(file: string): Promise<string[] | null> {
    const source = createReadStream(file);
    const lines = createInterface({ input: source.pipe(createGunzip()), crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (line.startsWith('INSERT INTO `kysely_migration` VALUES')) {
          return [...line.matchAll(/\('((?:[^'\\]|\\.)*)',/g)].map((match) => match[1] ?? '');
        }
      }
      return null;
    } finally {
      lines.close();
      source.destroy();
    }
  }

  private async write(type: BackupType, fileName: string, produce: (out: Writable) => Promise<void>): Promise<BackupFileResult> {
    const id = await this.deps.runs.start(type, fileName, this.deps.now());
    const final = path.join(this.directory, fileName);
    const partial = `${final}.part`;
    try {
      const gzip = createGzip();
      const done = pipeline(gzip, createWriteStream(partial, { mode: 0o600 }));
      await produce(gzip);
      gzip.end();
      await done;
      await rename(partial, final);
      const sizeBytes = (await stat(final)).size;
      await this.deps.runs.finish(id, { status: 'success', sizeBytes, error: null }, this.deps.now());
      return { type, fileName, sizeBytes };
    } catch (error) {
      await rm(partial, { force: true });
      const message = error instanceof Error ? error.message : String(error);
      await this.deps.runs.finish(id, { status: 'failed', sizeBytes: null, error: message }, this.deps.now());
      throw new Error(`${type.toUpperCase()} backup failed: ${message}`, { cause: error });
    }
  }

  private dumpSql(out: Writable, signal?: AbortSignal): Promise<void> {
    return runDump(this.deps.target, out, signal);
  }

  private async exportJsonl(out: Writable, signal?: AbortSignal): Promise<void> {
    const exporter = this.deps.exporter;
    const exportedAt = this.deps.now().toISOString();
    const schema = await exporter.schemaVersion();
    async function* lines(): AsyncGenerator<string> {
      yield `${JSON.stringify({ format: 'jellyfin-stat-export', version: 1, app: APP_NAME, appVersion: APP_VERSION, schema, exportedAt, tables: EXPORT_TABLES })}\n`;
      for (const table of EXPORT_TABLES) {
        for await (const row of exporter.rows(table)) {
          if (signal?.aborted) throw new Error('backup interrupted');
          yield `${JSON.stringify({ table, row })}\n`;
        }
      }
    }
    await pipeline(Readable.from(lines()), out, { end: false });
  }

  /** Garde les `retention` sauvegardes les plus récentes (leurs deux fichiers) ; supprime les autres. */
  private async rotate(): Promise<string[]> {
    const { retention } = await this.deps.settings.get();
    const removed: string[] = [];
    for (const entry of (await this.list()).filter((item) => !item.imported && !item.beforeMigration).slice(retention)) {
      for (const file of [entry.sql, entry.jsonl]) {
        if (!file) continue;
        await rm(path.join(this.directory, file.fileName), { force: true });
        removed.push(file.fileName);
      }
    }
    return removed;
  }

  private async presentFiles(): Promise<string[]> {
    try {
      return (await readdir(this.directory)).filter((file) => BACKUP_FILE_PATTERN.test(file));
    } catch {
      return [];
    }
  }
}
