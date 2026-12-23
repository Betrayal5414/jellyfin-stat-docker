import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../http-error.js';

/** En-têtes de sécurité des réponses de l'API (JSON uniquement, jamais affichées dans une page). */
export function apiSecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control', 'no-store');
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'jellyfin-stat';

/**
 * Protection CSRF, en complément du cookie SameSite=Strict : toute requête qui modifie des données
 * doit porter `X-Requested-With: jellyfin-stat`, en-tête qu'un formulaire tiers ne peut pas ajouter.
 */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method) || req.get(CSRF_HEADER) === CSRF_VALUE) {
    next();
    return;
  }
  next(new HttpError(403, 'CSRF_HEADER_MISSING', 'En-tête de sécurité manquant.'));
}
