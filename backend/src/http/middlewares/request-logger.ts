import type { NextFunction, Request, Response } from 'express';
import type { Logger } from '../../lib/logger.js';

/**
 * Journal des requêtes : méthode, chemin (sans paramètres de requête), statut, durée, IP.
 * Aucun en-tête ni corps n'est journalisé.
 */
export function requestLogger(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      logger[level](
        { method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, durationMs: Math.round(durationMs), ip: req.ip },
        'HTTP request',
      );
    });
    next();
  };
}
