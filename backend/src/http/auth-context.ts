import type { Response } from 'express';
import type { AuthContext } from '../services/auth/auth.service.js';

const AUTH_LOCAL_KEY = 'auth';

export function setAuthContext(res: Response, context: AuthContext): void {
  res.locals[AUTH_LOCAL_KEY] = context;
}

/** Contexte d'authentification posé par `requireAuth`. Ne s'utilise que derrière ce middleware. */
export function getAuthContext(res: Response): AuthContext {
  const context = res.locals[AUTH_LOCAL_KEY] as AuthContext | undefined;
  if (!context) {
    throw new Error('getAuthContext called on a route not protected by requireAuth.');
  }
  return context;
}
