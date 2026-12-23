import type { AuthSessionResponse, AuthUser } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../services/auth/account-policy.js';
import { AuthError, type AuthService } from '../../services/auth/auth.service.js';
import { getAuthContext } from '../auth-context.js';
import { HttpError } from '../http-error.js';
import type { SessionCookie } from '../session-cookie.js';

const loginSchema = z.object({
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères`)
    .max(PASSWORD_MAX_LENGTH),
});

/** Réponse 429 commune à la connexion, au changement de mot de passe et au premier lancement. */
export function tooManyAttempts(retryAfterSeconds = 60): HttpError {
  return new HttpError(
    429,
    'TOO_MANY_ATTEMPTS',
    `Trop de tentatives. Réessayez dans ${Math.ceil(retryAfterSeconds / 60)} minute(s).`,
    undefined,
    { 'Retry-After': String(retryAfterSeconds) },
  );
}

/** Erreur HTTP d'une erreur d'authentification (connexion, mot de passe, phrase de secours). */
export function authHttpError(error: AuthError): HttpError {
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return new HttpError(401, 'INVALID_CREDENTIALS', 'Identifiant ou mot de passe incorrect.');
    case 'INVALID_CURRENT_PASSWORD':
      // 403 et non 401 : la session reste valide, seul le mot de passe saisi est faux.
      return new HttpError(403, 'INVALID_CURRENT_PASSWORD', 'Le mot de passe actuel est incorrect.');
    case 'RECOVERY_PHRASE_INVALID':
      return new HttpError(403, 'RECOVERY_PHRASE_INVALID', 'Phrase de secours incorrecte.');
    case 'SETUP_REQUIRED':
      return new HttpError(409, 'SETUP_REQUIRED', "Aucun compte n'existe encore : suivez l'assistant de premier lancement.");
    case 'TOO_MANY_ATTEMPTS':
      return tooManyAttempts(error.retryAfterSeconds);
  }
}

function toResponse(user: AuthUser, expiresAt: Date): AuthSessionResponse {
  return { user, expiresAt: expiresAt.toISOString() };
}

export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookie: SessionCookie,
  ) {}

  login = async (req: Request, res: Response): Promise<void> => {
    const credentials = loginSchema.parse(req.body);
    try {
      const result = await this.auth.login({
        ...credentials,
        ip: req.ip ?? 'inconnue',
        userAgent: req.get('user-agent') ?? null,
      });
      this.cookie.write(res, result.token, this.auth.sessionTtlSeconds);
      res.status(200).json(toResponse(result.user, result.expiresAt));
    } catch (error) {
      throw error instanceof AuthError ? authHttpError(error) : error;
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const token = this.cookie.read(req);
    if (token) await this.auth.logout(token);
    this.cookie.clear(res);
    res.status(204).end();
  };

  me = (_req: Request, res: Response): void => {
    const { user, expiresAt } = getAuthContext(res);
    res.json(toResponse(user, expiresAt));
  };

  changePassword = async (req: Request, res: Response): Promise<void> => {
    const input = changePasswordSchema.parse(req.body);
    try {
      await this.auth.changePassword({ ...input, context: getAuthContext(res), ip: req.ip ?? 'inconnue' });
    } catch (error) {
      throw error instanceof AuthError ? authHttpError(error) : error;
    }
    res.status(204).end();
  };
}
