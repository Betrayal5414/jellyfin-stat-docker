import type { CreateAccountResponse, HistoryImportStatusResponse, SetupStatusResponse, SyncRunRequestResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_PATTERN,
} from '../../services/auth/account-policy.js';
import type { AuthService } from '../../services/auth/auth.service.js';
import { BackupReceiveError } from '../../services/backups/backup-service.js';
import { HistoryImportUnavailableError, type HistoryImportService } from '../../services/backups/history-import.js';
import { RestoreRefusedError } from '../../services/backups/restore-service.js';
import { SetupError, type SetupService } from '../../services/auth/setup.service.js';
import { HttpError } from '../http-error.js';
import type { SessionCookie } from '../session-cookie.js';
import { tooManyAttempts } from './auth.controller.js';
import { RESTORE_REFUSALS, toRestoreDetailDto } from './backups.controller.js';

const createAccountSchema = z.object({
  setupCode: z.string().trim().min(1).max(64),
  username: z
    .string()
    .trim()
    .min(1)
    .max(USERNAME_MAX_LENGTH)
    .regex(USERNAME_PATTERN, 'lettres, chiffres, espaces et . _ @ - uniquement, en commençant par une lettre ou un chiffre'),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères`)
    .max(PASSWORD_MAX_LENGTH),
});

function toHttpError(error: SetupError): HttpError {
  switch (error.code) {
    case 'SETUP_ALREADY_DONE':
      return new HttpError(409, 'SETUP_ALREADY_DONE', 'Le compte de l’application existe déjà : connectez-vous.');
    case 'SETUP_CODE_INVALID':
      return new HttpError(
        403,
        'SETUP_CODE_INVALID',
        'Code de configuration incorrect. Il figure dans les journaux du backend (il change à chaque démarrage).',
      );
    case 'TOO_MANY_ATTEMPTS':
      return tooManyAttempts(error.retryAfterSeconds);
  }
}

/** Erreurs de la reprise d'historique, toutes levées avant tout changement de la base. */
function historyImportError(error: unknown): never {
  if (error instanceof HistoryImportUnavailableError) throw new HttpError(409, 'CONFLICT', error.message);
  if (error instanceof BackupReceiveError) throw new HttpError(400, 'VALIDATION_ERROR', error.message);
  if (error instanceof RestoreRefusedError) {
    const refusal = RESTORE_REFUSALS[error.code];
    throw new HttpError(refusal.status, refusal.code, error.message);
  }
  throw error;
}

/**
 * Assistant de premier lancement : état et création du compte (routes publiques), puis reprise de
 * l'historique d'une autre installation (routes réservées au compte, ouvertes par la création).
 */
export class SetupController {
  constructor(
    private readonly setup: SetupService,
    private readonly auth: AuthService,
    private readonly cookie: SessionCookie,
    private readonly historyImport: HistoryImportService,
  ) {}

  status = async (_req: Request, res: Response): Promise<void> => {
    const body: SetupStatusResponse = await this.setup.status();
    res.json(body);
  };

  createAccount = async (req: Request, res: Response): Promise<void> => {
    const input = createAccountSchema.parse(req.body);
    try {
      const result = await this.setup.createAccount({ ...input, ip: req.ip ?? 'inconnue', userAgent: req.get('user-agent') ?? null });
      this.cookie.write(res, result.token, this.auth.sessionTtlSeconds);
      const body: CreateAccountResponse = {
        user: result.user,
        expiresAt: result.expiresAt.toISOString(),
        recoveryPhrase: result.recoveryPhrase,
      };
      res.status(201).json(body);
    } catch (error) {
      throw error instanceof SetupError ? toHttpError(error) : error;
    }
  };

  historyImportStatus = async (_req: Request, res: Response): Promise<void> => {
    const restore = this.historyImport.status();
    const body: HistoryImportStatusResponse = { pending: await this.historyImport.pending(), restore: restore ? toRestoreDetailDto(restore) : null };
    res.json(body);
  };

  /** Corps brut : la sauvegarde SQL d'une autre installation (`.sql.gz` ou `.sql`). 202 : reprise lancée. */
  startHistoryImport = async (req: Request, res: Response): Promise<void> => {
    await this.historyImport.start(req).catch(historyImportError);
    const body: SyncRunRequestResponse = { accepted: true };
    res.status(202).json(body);
  };

  /** L'utilisateur commence à zéro (204). */
  skipHistoryImport = async (_req: Request, res: Response): Promise<void> => {
    await this.historyImport.skip();
    res.status(204).end();
  };
}
