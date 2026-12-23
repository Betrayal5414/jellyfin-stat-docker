import type { RecoveryPhraseResponse, RecoveryPhraseStatus, ResetPasswordResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../services/auth/account-policy.js';
import { AuthError, type AuthService } from '../../services/auth/auth.service.js';
import type { RecoveryService } from '../../services/auth/recovery.service.js';
import type { SessionCookie } from '../session-cookie.js';
import { authHttpError } from './auth.controller.js';

const resetSchema = z.object({
  phrase: z.string().trim().min(1).max(500),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères`)
    .max(PASSWORD_MAX_LENGTH),
});

const verifySchema = z.object({ phrase: resetSchema.shape.phrase });

const regenerateSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

function rethrow(error: unknown): never {
  throw error instanceof AuthError ? authHttpError(error) : error;
}

/** Mot de passe oublié (route publique) et phrase de secours (routes protégées). */
export class RecoveryController {
  constructor(
    private readonly recovery: RecoveryService,
    private readonly auth: AuthService,
    private readonly cookie: SessionCookie,
  ) {}

  /** Première étape de « Mot de passe oublié » : 204 si la phrase est la bonne, rien n'est modifié. */
  verifyPhrase = async (req: Request, res: Response): Promise<void> => {
    const input = verifySchema.parse(req.body);
    await this.recovery.verifyPhrase({ ...input, ip: req.ip ?? 'inconnue' }).catch(rethrow);
    res.status(204).end();
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    const input = resetSchema.parse(req.body);
    const result = await this.recovery
      .resetPassword({ ...input, ip: req.ip ?? 'inconnue', userAgent: req.get('user-agent') ?? null })
      .catch(rethrow);
    this.cookie.write(res, result.token, this.auth.sessionTtlSeconds);
    const body: ResetPasswordResponse = { user: result.user, expiresAt: result.expiresAt.toISOString() };
    res.status(200).json(body);
  };

  status = async (_req: Request, res: Response): Promise<void> => {
    const status = await this.recovery.status();
    const body: RecoveryPhraseStatus = { configured: status.configured, createdAt: status.createdAt?.toISOString() ?? null };
    res.json(body);
  };

  regenerate = async (req: Request, res: Response): Promise<void> => {
    const input = regenerateSchema.parse(req.body);
    const result = await this.recovery.regenerate({ ...input, ip: req.ip ?? 'inconnue' }).catch(rethrow);
    const body: RecoveryPhraseResponse = { words: result.words, createdAt: result.createdAt.toISOString() };
    res.status(201).json(body);
  };
}
