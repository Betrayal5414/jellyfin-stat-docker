import type {
  BackupDto,
  BackupListResponse,
  BackupSettingsResponse,
  MaintenanceStatusDto,
  RestoreDetailDto,
  RestoreStatusDto,
  SyncRunRequestResponse,
} from '@contracts';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { BACKUP_ID_PATTERN, type BackupEntry, type BackupService } from '../../services/backups/backup-service.js';
import { backupSettingsSchema, type BackupSettingsService } from '../../services/backups/backup-settings.js';
import { RestoreRefusedError, type RestoreService, type RestoreStatus } from '../../services/backups/restore-service.js';
import type { JobScheduler } from '../../services/sync/scheduler.js';
import { HttpError } from '../http-error.js';
import { toJobDto } from './sync.controller.js';

const idSchema = z.string().regex(BACKUP_ID_PATTERN, 'invalid backup identifier');
const formatSchema = z.object({ format: z.enum(['sql', 'jsonl']) });
const restoreSchema = z.object({ confirm: z.string().max(128) }).strict();
const updateSchema = backupSettingsSchema.partial().strict();

const toDto = (entry: BackupEntry): BackupDto => ({
  id: entry.id,
  createdAt: entry.createdAt.toISOString(),
  beforeRestore: entry.beforeRestore,
  imported: entry.imported,
  beforeMigration: entry.beforeMigration,
  sql: entry.sql,
  jsonl: entry.jsonl,
});

/** État public de la restauration : ni message d'erreur ni nom de fichier. */
const toRestoreDto = (status: RestoreStatus): RestoreStatusDto => ({
  state: status.state,
  step: status.step,
  backupCreatedAt: status.backupCreatedAt.toISOString(),
  startedAt: status.startedAt.toISOString(),
  finishedAt: status.finishedAt?.toISOString() ?? null,
  rolledBack: status.rolledBack,
});

export const toRestoreDetailDto = (status: RestoreStatus): RestoreDetailDto => ({
  ...toRestoreDto(status),
  error: status.error,
  ...(status.errorKey ? { errorKey: status.errorKey, errorParams: status.errorParams } : {}),
  safetyBackupId: status.safetyBackupId,
});

export const RESTORE_REFUSALS: Record<RestoreRefusedError['code'], { status: number; code: 'NOT_FOUND' | 'RESTORE_CONFIRMATION_INVALID' | 'CONFLICT' | 'RESTORE_INCOMPATIBLE' }> = {
  not_found: { status: 404, code: 'NOT_FOUND' },
  confirmation: { status: 400, code: 'RESTORE_CONFIRMATION_INVALID' },
  busy: { status: 409, code: 'CONFLICT' },
  incompatible: { status: 409, code: 'RESTORE_INCOMPATIBLE' },
};

/**
 * Sauvegardes : liste (fichiers présents), lancement immédiat (tâche `backup` du planificateur),
 * téléchargement d'un format, suppression, restauration et réglages. La restauration existe aussi
 * en ligne de commande (`npm run backup:restore`), backend arrêté.
 */
export class BackupsController {
  constructor(
    private readonly backups: BackupService,
    private readonly settings: BackupSettingsService,
    private readonly scheduler: JobScheduler,
    private readonly restore: RestoreService,
  ) {}

  list = async (_req: Request, res: Response): Promise<void> => {
    const [settings, items, jobs] = await Promise.all([this.settings.get(), this.backups.list(), this.scheduler.getStatus()]);
    const job = jobs.find((entry) => entry.name === 'backup');
    const failure = await this.backups.lastFailure(items[0]);
    const restore = this.restore.status();
    const body: BackupListResponse = {
      settings,
      job: job ? toJobDto(job) : null,
      items: items.map(toDto),
      lastFailure: failure ? { createdAt: failure.createdAt.toISOString(), error: failure.error } : null,
      restore: restore ? toRestoreDetailDto(restore) : null,
      databaseName: this.backups.databaseName,
    };
    res.json(body);
  };

  run = (_req: Request, res: Response): void => {
    if (this.scheduler.request('backup', 'manual') === 'already_queued') {
      throw new HttpError(409, 'CONFLICT', 'backups.busy');
    }
    const body: SyncRunRequestResponse = { accepted: true };
    res.status(202).json(body);
  };

  /** Un des deux fichiers d'une sauvegarde (`?format=sql` ou `?format=jsonl`). */
  download = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const { format } = formatSchema.parse(req.query);
    const file = await this.backups.fileOf(id, format);
    if (!file) throw new HttpError(404, 'NOT_FOUND', 'backups.fileNotFound');
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Length', String(file.sizeBytes));
    // Nom de fichier contrôlé (motif fixe) : aucun caractère à échapper.
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    await pipeline(this.backups.openRead(file.path), res);
  };

  /** Supprime les deux fichiers d'une sauvegarde (204) ; 409 pendant l'écriture d'une sauvegarde. */
  remove = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const job = (await this.scheduler.getStatus()).find((entry) => entry.name === 'backup');
    if (job?.running) throw new HttpError(409, 'CONFLICT', 'backups.writing');
    if (!(await this.backups.remove(id))) throw new HttpError(404, 'NOT_FOUND', 'backups.notFound');
    res.status(204).end();
  };

  /** Lance la restauration (202) ; son avancement se lit dans `GET /maintenance`. */
  startRestore = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const { confirm } = restoreSchema.parse(req.body ?? {});
    try {
      await this.restore.start(id, confirm);
    } catch (error) {
      if (!(error instanceof RestoreRefusedError)) throw error;
      const refusal = RESTORE_REFUSALS[error.code];
      throw new HttpError(refusal.status, refusal.code, error.key, { params: error.params });
    }
    const body: SyncRunRequestResponse = { accepted: true };
    res.status(202).json(body);
  };

  /** Route publique : l'interface la suit pendant une restauration, quand la session n'existe plus. */
  maintenance = (_req: Request, res: Response): void => {
    const restore = this.restore.status();
    const body: MaintenanceStatusDto = { active: this.restore.active, restore: restore ? toRestoreDto(restore) : null };
    res.setHeader('Cache-Control', 'no-store');
    res.json(body);
  };

  getSettings = async (_req: Request, res: Response): Promise<void> => {
    const body: BackupSettingsResponse = { settings: await this.settings.get() };
    res.json(body);
  };

  updateSettings = async (req: Request, res: Response): Promise<void> => {
    const parsed = updateSchema.parse(req.body ?? {});
    const input = Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined));
    const { settings, frequencyChanged } = await this.settings.update(input);
    if (frequencyChanged) await this.scheduler.reschedule('backup');
    const body: BackupSettingsResponse = { settings };
    res.json(body);
  };
}
