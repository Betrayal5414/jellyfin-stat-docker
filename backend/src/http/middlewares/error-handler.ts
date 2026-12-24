import type { ApiErrorBody, ApiErrorCode, ApiMessageKey } from '@contracts';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { Logger } from '../../lib/logger.js';
import { HttpError } from '../http-error.js';
import { serverMessage } from '../messages.js';

function send(res: Response, status: number, body: ApiErrorBody): void {
  res.status(status).json(body);
}

/** Corps d'une erreur connue, sans valeur à insérer. */
function known(code: ApiErrorCode, key: ApiMessageKey): ApiErrorBody {
  return { error: { code, key, message: serverMessage(key) } };
}

/** Erreur levée par le lecteur JSON d'Express (body-parser). */
function bodyParserErrorType(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'type' in error && typeof error.type === 'string') {
    return error.type;
  }
  return undefined;
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new HttpError(404, 'NOT_FOUND', 'common.notFound'));
}

/** Gestion centralisée des erreurs : format unique, aucune trace de pile renvoyée au client. */
export function errorHandler(logger: Logger) {
  // Express reconnaît un gestionnaire d'erreurs à ses 4 paramètres.
  return (error: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (error instanceof HttpError) {
      for (const [name, value] of Object.entries(error.headers)) res.setHeader(name, value);
      send(res, error.status, {
        error: {
          code: error.code,
          key: error.key,
          ...(error.params === undefined ? {} : { params: error.params }),
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      });
      return;
    }
    if (error instanceof ZodError) {
      send(res, 400, {
        error: {
          ...known('VALIDATION_ERROR', 'common.invalidData').error,
          details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        },
      });
      return;
    }
    switch (bodyParserErrorType(error)) {
      case 'entity.parse.failed':
        send(res, 400, known('INVALID_JSON', 'common.invalidJson'));
        return;
      case 'entity.too.large':
        send(res, 413, known('PAYLOAD_TOO_LARGE', 'common.payloadTooLarge'));
        return;
    }
    logger.error({ err: error, method: req.method, path: req.originalUrl.split('?')[0] }, 'unhandled error');
    send(res, 500, known('INTERNAL_ERROR', 'common.internalError'));
  };
}
