import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough, Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { Db } from '../../db/database.js';
import { JellystatImporter, type ImportMode, type ImportReport } from '../../importers/jellystat/importer.js';
import { ByteLimit } from '../../lib/byte-limit.js';
import type { Logger } from '../../lib/logger.js';
import type { ImportRepository } from '../../repositories/import.repository.js';
import { MessageError } from '../../lib/message-error.js';

/**
 * Import Jellystat lancé depuis l'interface (phase 21b) :
 * 1. le navigateur envoie l'export (compressé en gzip) ; il est décompressé au fil de l'eau et
 *    écrit sur le disque sous son empreinte SHA-256 (`<empreinte>.jsonl`), sans passer par la mémoire ;
 * 2. une **simulation** démarre aussitôt, en arrière-plan (un import de 40 Mo dure plusieurs dizaines
 *    de secondes : une requête qui l'attendrait serait coupée par le proxy) ;
 * 3. l'import réel est lancé ensuite à partir de la simulation, sur le même fichier, qui est supprimé
 *    une fois l'import réussi.
 * Un seul import à la fois dans ce processus. L'importeur est celui de la ligne de commande (phase 9) :
 * mêmes règles, aucun doublon, fichier déjà importé reconnu par son empreinte.
 */

/** Taille maximale reçue (compressée) et décompressée. Votre export : 2,8 Mo compressé, 43,7 Mo. */
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_EXPORT_BYTES = 2 * 1024 * 1024 * 1024;
/** Un fichier reçu mais jamais importé est supprimé après ce délai (au prochain envoi). */
export const UPLOAD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export class ImportBusyError extends MessageError {
  constructor() {
    super('imports.busy');
  }
}

export class ImportTooLargeError extends MessageError {}

export class ImportUnavailableError extends MessageError {}

export interface CurrentImport {
  mode: ImportMode;
  /** Empreinte SHA-256 du fichier (celle renvoyée à l'envoi). */
  sha256: string;
  fileName: string;
  linesRead: number;
  /** Nombre de lignes du fichier (compté à la réception) : avancement = linesRead / totalLines. */
  totalLines: number | null;
  startedAt: Date;
}

/** Informations gardées à côté du fichier reçu (`<empreinte>.json`). */
interface UploadMeta {
  name: string;
  lines: number;
}

export interface ImportServiceDependencies {
  directory: string;
  db: Db;
  runs: ImportRepository;
  logger: Logger;
  now: () => Date;
  /**
   * Prend en compte les lectures importées dans les statistiques (actualisation incrémentale). Appelée
   * à la fin d'un import réel, avant qu'il soit annoncé terminé : sans elle, les rapports restent vides
   * jusqu'à l'actualisation suivante (jusqu'à une minute).
   */
  refreshStats?: () => Promise<unknown>;
}

/** Interrompt le flux au-delà de `max` octets. */
const byteLimit = (max: number, key: 'imports.uploadTooLarge' | 'imports.exportTooLarge') =>
  new ByteLimit(max, () => new ImportTooLargeError(key, { megabytes: Math.round(max / 1_048_576) }));

/** Nom affiché : nom de fichier seul, sans caractère de contrôle, 200 caractères au plus. */
export function displayName(raw: string | undefined): string {
  let name = raw ?? '';
  try {
    name = decodeURIComponent(name);
  } catch {
    // Nom mal encodé : gardé tel quel.
  }
  name = path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return name || 'export-jellystat.jsonl';
}

const SHA256 = /^[0-9a-f]{64}$/;

export class ImportService {
  readonly directory: string;
  private current: CurrentImport | null = null;
  private task: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: ImportServiceDependencies) {
    this.directory = path.resolve(deps.directory);
  }

  /** Import en cours dans ce processus (`null` sinon). */
  status(): CurrentImport | null {
    return this.current ? { ...this.current } : null;
  }

  /** Attend la fin de l'import en cours (tests, arrêt). */
  whenIdle(): Promise<unknown> {
    return this.task.catch(() => undefined);
  }

  /**
   * Reçoit un export (gzip si `compressed`), l'enregistre et lance la simulation en arrière-plan.
   * Renvoie l'empreinte du fichier.
   */
  async receive(body: Readable, rawName: string | undefined, compressed: boolean): Promise<{ sha256: string }> {
    if (this.current) throw new ImportBusyError();
    await mkdir(this.directory, { recursive: true });
    await this.removeStaleFiles();
    const partial = path.join(this.directory, `envoi-${randomBytes(8).toString('hex')}.part`);
    const hash = createHash('sha256');
    let lines = 0;
    let lastByte = 0x0a;
    // Empreinte et nombre de lignes calculés au passage, sans relire le fichier.
    const hasher = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        for (const byte of chunk) if (byte === 0x0a) lines += 1;
        if (chunk.length > 0) lastByte = chunk[chunk.length - 1]!;
        callback(null, chunk);
      },
    });
    try {
      await pipeline(
        body,
        byteLimit(MAX_UPLOAD_BYTES, 'imports.uploadTooLarge'),
        compressed ? createGunzip() : new PassThrough(),
        byteLimit(MAX_EXPORT_BYTES, 'imports.exportTooLarge'),
        hasher,
        createWriteStream(partial, { mode: 0o600 }),
      );
    } catch (error) {
      await rm(partial, { force: true });
      if (error instanceof ImportTooLargeError) throw error;
      // gzip invalide, envoi interrompu…
      throw new ImportUnavailableError('imports.unreadable', { reason: error instanceof Error ? error.message : String(error) }, { cause: error });
    }
    const sha256 = hash.digest('hex');
    if ((await stat(partial)).size === 0) {
      await rm(partial, { force: true });
      throw new ImportUnavailableError('common.emptyFile');
    }
    await rename(partial, this.fileOf(sha256));
    const meta: UploadMeta = { name: displayName(rawName), lines: lastByte === 0x0a ? lines : lines + 1 };
    await writeFile(this.metaOf(sha256), JSON.stringify(meta), { mode: 0o600 });
    this.start(sha256, 'dry_run');
    return { sha256 };
  }

  /** Lance l'import réel à partir d'une simulation réussie dont le fichier est encore présent. */
  async apply(runId: number): Promise<void> {
    if (this.current) throw new ImportBusyError();
    const run = await this.deps.runs.findRun(runId);
    if (!run || run.mode !== 'dry_run' || run.status !== 'success' || !(await this.hasFile(run.file_sha256))) {
      throw new ImportUnavailableError('imports.simulationUnavailable');
    }
    this.start(run.file_sha256, 'apply');
  }

  /**
   * Supprime un import de la liste (rapport et anomalies). Les lectures déjà importées restent. Le
   * fichier reçu est supprimé quand plus aucun import ne s'y rapporte. Refusé pendant un import.
   */
  async remove(runId: number): Promise<'removed' | 'not_found'> {
    const run = await this.deps.runs.findRun(runId);
    if (!run) return 'not_found';
    if (this.current || run.status === 'running') throw new ImportBusyError();
    await this.deps.runs.deleteRun(runId);
    if (SHA256.test(run.file_sha256) && (await this.deps.runs.countRunsForFile(run.file_sha256)) === 0) {
      await Promise.all([rm(this.fileOf(run.file_sha256), { force: true }), rm(this.metaOf(run.file_sha256), { force: true })]);
    }
    this.deps.logger.info({ runId, fileName: run.file_name }, 'import removed from the list');
    return 'removed';
  }

  /** Le fichier d'une simulation est-il encore disponible pour l'import réel ? */
  async hasFile(sha256: string): Promise<boolean> {
    if (!SHA256.test(sha256)) return false;
    try {
      return (await stat(this.fileOf(sha256))).isFile();
    } catch {
      return false;
    }
  }

  private start(sha256: string, mode: ImportMode): void {
    const startedAt = this.deps.now();
    const current: CurrentImport = { mode, sha256, fileName: '', linesRead: 0, totalLines: null, startedAt };
    this.current = current;
    this.task = (async () => {
      const meta = await this.readMeta(sha256);
      current.fileName = meta.name;
      current.totalLines = meta.lines;
      const importer = new JellystatImporter(this.deps.db, this.deps.logger, this.deps.now);
      const report: ImportReport = await importer.run(this.fileOf(sha256), mode, (lines) => (current.linesRead = lines), meta.name);
      current.linesRead = report.linesRead;
      if (mode === 'apply') {
        await Promise.all([rm(this.fileOf(sha256), { force: true }), rm(this.metaOf(sha256), { force: true })]);
        await this.refreshStats();
      }
      return report;
    })()
      .catch((error: unknown) => this.deps.logger.error({ err: error, mode }, 'Jellystat import from the interface failed'))
      .finally(() => {
        this.current = null;
      });
  }

  /** Statistiques à jour après un import réel ; un échec est seulement journalisé (l'actualisation suivante s'en charge). */
  private async refreshStats(): Promise<void> {
    if (!this.deps.refreshStats) return;
    try {
      await this.deps.refreshStats();
    } catch (error) {
      this.deps.logger.error({ err: error }, 'statistics not refreshed after the import: they will be at the next refresh');
    }
  }

  /** Supprime les fichiers reçus depuis plus de `UPLOAD_RETENTION_MS` (simulations jamais importées). */
  private async removeStaleFiles(): Promise<void> {
    const limit = this.deps.now().getTime() - UPLOAD_RETENTION_MS;
    for (const file of await readdir(this.directory)) {
      if (!/^([0-9a-f]{64}\.(jsonl|json)|envoi-[0-9a-f]{16}\.part)$/.test(file)) continue;
      const target = path.join(this.directory, file);
      if ((await stat(target)).mtimeMs < limit) await rm(target, { force: true });
    }
  }

  private fileOf(sha256: string): string {
    return path.join(this.directory, `${sha256}.jsonl`);
  }

  private metaOf(sha256: string): string {
    return path.join(this.directory, `${sha256}.json`);
  }

  private async readMeta(sha256: string): Promise<UploadMeta> {
    try {
      const meta = JSON.parse(await readFile(this.metaOf(sha256), 'utf8')) as Partial<UploadMeta>;
      if (typeof meta.name === 'string' && typeof meta.lines === 'number') return { name: meta.name, lines: meta.lines };
    } catch {
      // Informations absentes ou abîmées : valeurs de repli.
    }
    return { name: `${sha256.slice(0, 12)}.jsonl`, lines: 0 };
  }
}
