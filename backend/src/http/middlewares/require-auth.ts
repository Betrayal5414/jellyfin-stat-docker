import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthService } from '../../services/auth/auth.service.js';
import { setAuthContext } from '../auth-context.js';
import { HttpError } from '../http-error.js';
import type { SessionCookie } from '../session-cookie.js';

/** Exige une session valide ; la prolonge (et renvoie le cookie) lorsqu'elle est renouvelée. */
export function requireAuth(auth: AuthService, cookie: SessionCookie): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = cookie.read(req);
    const result = token ? await auth.authenticate(token) : null;
    if (!token || !result) {
      if (token) cookie.clear(res);
      throw new HttpError(401, 'UNAUTHENTICATED', 'Authentification requise.');
    }
    if (result.renewed) cookie.write(res, token, auth.sessionTtlSeconds);
    setAuthContext(res, result.context);
    next();
  };
}
