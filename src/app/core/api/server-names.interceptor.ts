import { HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { map } from 'rxjs';
import { localizeServerNames } from '../i18n/server-names';
import { API_BASE } from './api';

/** Réponses JSON de l'API : noms de remplacement et noms calculés traduits (`localizeServerNames`). */
export const serverNamesInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.includes(API_BASE) || (req.responseType !== 'json' && req.responseType !== undefined)) return next(req);
  return next(req).pipe(map((event) => (event instanceof HttpResponse && event.body !== null ? event.clone({ body: localizeServerNames(event.body) }) : event)));
};
