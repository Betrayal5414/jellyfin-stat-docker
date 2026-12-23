import type { ApiErrorBody } from '@contracts';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { Logger } from '../../lib/logger.js';
import { HttpError } from '../http-error.js';

function send(res: Response, status: number, body: ApiErrorBody): void {
  res.status(status).json(body);
}

/** Erreur levée par le lecteur JSON d'Express (body-parser). */
function bodyParserErrorType(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'type' in error && typeof error.type === 'string') {
    return error.type;
  }
  return undefined;
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new HttpError(404, 'NOT_FOUND', 'Ressource introuvable.'));
}

/** Gestion centralisée des erreurs : format unique, aucune trace de pile renvoyée au client. */
export function errorHandler(logger: Logger) {
  // Express reconnaît un gestionnaire d'erreurs à ses 4 paramètres.
  return (error: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (error instanceof HttpError) {
      for (const [name, value] of Object.entries(error.headers)) res.setHeader(name, value);
      send(res, error.status, {
        error: { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) },
      });
      return;
    }
    if (error instanceof ZodError) {
      send(res, 400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Données invalides.',
          details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        },
      });
      return;
    }
    switch (bodyParserErrorType(error)) {
      case 'entity.parse.failed':
        send(res, 400, { error: { code: 'INVALID_JSON', message: 'Corps JSON invalide.' } });
        return;
      case 'entity.too.large':
        send(res, 413, { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Requête trop volumineuse.' } });
        return;
    }
    logger.error({ err: error, method: req.method, path: req.originalUrl.split('?')[0] }, 'erreur non gérée');
    send(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Erreur interne du serveur.' } });
  };
}
