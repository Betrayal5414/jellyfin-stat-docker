import type { ImportDetailResponse, ImportListResponse, ImportReportDto, ImportRunDto, ImportUploadResponse, SyncRunRequestResponse } from '@contracts';
import type { Request, Response } from 'express';
import { finished } from 'node:stream/promises';
import { z } from 'zod';
import type { ImportRepository } from '../../repositories/import.repository.js';
import { ImportBusyError, ImportTooLargeError, ImportUnavailableError, type ImportService } from '../../services/imports/import-service.js';
import { HttpError } from '../http-error.js';

type RunRow = NonNullable<Awaited<ReturnType<ImportRepository['findRun']>>>;

function toDto(row: RunRow, canApply: boolean): ImportRunDto {
  return {
    id: row.id,
    source: row.source,
    fileName: row.file_name,
    mode: row.mode,
    status: row.status,
    startedAt: row.started_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
    report: row.counters === null ? null : (JSON.parse(row.counters) as ImportReportDto),
    canApply,
  };
}

const idSchema = z.coerce.number().int().positive();
/** Types acceptés pour l'envoi d'un export : compressé (gzip) ou tel quel. */
const GZIP_TYPES = new Set(['application/gzip', 'application/x-gzip']);
const PLAIN_TYPES = new Set(['application/x-ndjson', 'application/jsonl', 'application/octet-stream', 'text/plain']);

/** Lit le corps d'une requête jusqu'au bout sans le garder ; une coupure est ignorée. */
async function drain(req: Request): Promise<void> {
  if (req.readableEnded) return;
  req.resume();
  await finished(req).catch(() => undefined);
}

function translate(error: unknown): never {
  if (error instanceof ImportBusyError) throw new HttpError(409, 'CONFLICT', error.key);
  if (error instanceof ImportTooLargeError) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', error.key, { params: error.params });
  if (error instanceof ImportUnavailableError) throw new HttpError(400, 'VALIDATION_ERROR', error.key, { params: error.params });
  throw error;
}

/**
 * Imports Jellystat : rapports, envoi d'un export depuis l'interface (simulation automatique) et
 * import réel d'une simulation, retrait d'un import de la liste. La ligne de commande reste
 * possible (`import:jellystat`).
 */
export class ImportsController {
  constructor(
    private readonly imports: ImportRepository,
    private readonly service: ImportService,
  ) {}

  list = async (_req: Request, res: Response): Promise<void> => {
    const rows = await this.imports.listRuns(50);
    const items = await Promise.all(
      rows.map(async (row) => toDto(row, row.mode === 'dry_run' && row.status === 'success' && (await this.service.hasFile(row.file_sha256)))),
    );
    const current = this.service.status();
    const body: ImportListResponse = {
      items,
      current: current
        ? { mode: current.mode, sha256: current.sha256, fileName: current.fileName, linesRead: current.linesRead, totalLines: current.totalLines, startedAt: current.startedAt.toISOString() }
        : null,
    };
    res.json(body);
  };

  /** Corps brut : l'export, compressé (`Content-Type: application/gzip`) ou non ; nom dans `X-File-Name`. */
  upload = async (req: Request, res: Response): Promise<void> => {
    const type = (req.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!GZIP_TYPES.has(type) && !PLAIN_TYPES.has(type)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'imports.wrongContentType');
    }
    const { sha256 } = await this.service.receive(req, req.get('X-File-Name'), GZIP_TYPES.has(type)).catch(async (error: unknown) => {
      // Refus avant lecture du corps : le navigateur, encore en train d'envoyer, verrait une
      // connexion coupée au lieu du 409. Le corps est donc lu (et jeté) avant de répondre.
      if (error instanceof ImportBusyError) await drain(req);
      return translate(error);
    });
    const body: ImportUploadResponse = { accepted: true, sha256 };
    res.status(202).json(body);
  };

  apply = async (req: Request, res: Response): Promise<void> => {
    await this.service.apply(idSchema.parse(req.params['id'])).catch(translate);
    const body: SyncRunRequestResponse = { accepted: true };
    res.status(202).json(body);
  };

  /** Supprime un import de la liste (204) ; les lectures importées restent. 409 pendant un import. */
  remove = async (req: Request, res: Response): Promise<void> => {
    const outcome = await this.service.remove(idSchema.parse(req.params['id'])).catch(translate);
    if (outcome === 'not_found') throw new HttpError(404, 'NOT_FOUND', 'imports.notFound');
    res.status(204).end();
  };

  detail = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const run = await this.imports.findRun(id);
    if (!run) throw new HttpError(404, 'NOT_FOUND', 'imports.notFound');
    const issues = await this.imports.listIssues(id, 1000);
    const canApply = run.mode === 'dry_run' && run.status === 'success' && (await this.service.hasFile(run.file_sha256));
    const body: ImportDetailResponse = {
      run: toDto(run, canApply),
      issues: issues.map((issue) => ({ lineNo: issue.line_no, table: issue.table_name, severity: issue.severity, code: issue.code, message: issue.message })),
    };
    res.json(body);
  };
}
