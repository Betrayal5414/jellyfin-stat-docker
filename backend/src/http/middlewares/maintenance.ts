import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpError } from '../http-error.js';

/**
 * Maintenance (restauration de la base en cours) : toute l'API répond 503, sauf les routes
 * déclarées avant ce middleware (`/health`, `/maintenance`). La base est alors en cours de
 * remplacement : aucune lecture ni écriture ne doit l'atteindre, pas même la vérification de session.
 */
export function maintenanceGuard(isActive: () => boolean): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (isActive()) {
      throw new HttpError(503, 'MAINTENANCE', 'Restauration de la base en cours : l’application revient dans un instant.', undefined, {
        'Retry-After': '5',
      });
    }
    next();
  };
}
