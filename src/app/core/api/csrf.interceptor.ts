import type { HttpInterceptorFn } from '@angular/common/http';
import { API_BASE } from './api';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Protection CSRF exigée par le backend : toute écriture vers l'API porte
 * `X-Requested-With: jellyfin-stat` (sinon 403 CSRF_HEADER_MISSING).
 */
export const csrfInterceptor: HttpInterceptorFn = (req, next) => {
  if (SAFE_METHODS.has(req.method) || !req.url.startsWith(API_BASE)) return next(req);
  return next(req.clone({ setHeaders: { 'X-Requested-With': 'jellyfin-stat' } }));
};
