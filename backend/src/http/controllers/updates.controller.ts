import type { UpdateStatusResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from '../../services/auth/account-policy.js';
import { AuthError, type AuthService } from '../../services/auth/auth.service.js';
import { REPOSITORY_PATTERN, UpdateError, type UpdateService } from '../../services/updates/update-service.js';
import { HttpError } from '../http-error.js';
import { authHttpError } from './auth.controller.js';

const settingsSchema = z.object({
  repository: z.string().trim().regex(REPOSITORY_PATTERN, 'dépôt attendu sous la forme propriétaire/dépôt').max(200).optional(),
  token: z.string().trim().min(1).max(500).optional(),
});

const installSchema = z.object({ password: z.string().min(1).max(PASSWORD_MAX_LENGTH) });

function updateHttpError(error: UpdateError): HttpError {
  return error.code === 'busy' ? new HttpError(409, 'CONFLICT', error.message) : new HttpError(409, 'UPDATES_UNAVAILABLE', error.message);
}

function rethrow(error: unknown): never {
  if (error instanceof UpdateError) throw updateHttpError(error);
  if (error instanceof AuthError) throw authHttpError(error);
  throw error;
}

/** Mises à jour proposées par l'application (phase 27, décision D15). Routes protégées. */
export class UpdatesController {
  constructor(
    private readonly updates: UpdateService,
    private readonly auth: AuthService,
  ) {}

  status = async (_req: Request, res: Response): Promise<void> => {
    const body: UpdateStatusResponse = await this.updates.status();
    res.json(body);
  };

  saveSettings = async (req: Request, res: Response): Promise<void> => {
    const input = settingsSchema.parse(req.body);
    await this.updates.saveSettings(input).catch(rethrow);
    res.json(await this.updates.status());
  };

  check = async (_req: Request, res: Response): Promise<void> => {
    await this.updates.check().catch(rethrow);
    res.json(await this.updates.status());
  };

  install = async (req: Request, res: Response): Promise<void> => {
    const { password } = installSchema.parse(req.body);
    await this.auth.confirmPassword(password, req.ip ?? 'inconnue').catch(rethrow);
    await this.updates.startInstall().catch(rethrow);
    res.status(202).json(await this.updates.status());
  };
}
