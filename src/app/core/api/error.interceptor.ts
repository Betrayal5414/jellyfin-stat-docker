import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { SILENT_ERRORS, SKIP_AUTH_REDIRECT, apiErrorCode, apiErrorMessage } from './api';

/**
 * Erreurs des appels à l'API :
 * - 401 (session absente ou expirée) : retour à la page de connexion, puis retour à la page demandée ;
 * - autres erreurs : notification, sauf si l'appelant les gère (`SILENT_ERRORS`).
 * L'erreur est toujours transmise à l'appelant.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const messages = inject(MessageService);
  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 401 && !req.context.get(SKIP_AUTH_REDIRECT)) {
          auth.sessionExpired();
        } else if (error.status === 503 && apiErrorCode(error) === 'MAINTENANCE') {
          // Restauration en cours : la fenêtre de restauration informe déjà ; pas de notification par appel.
        } else if (!req.context.get(SILENT_ERRORS)) {
          messages.add({ severity: 'error', summary: $localize`Erreur`, detail: apiErrorMessage(error), life: 6000 });
        }
      }
      return throwError(() => error);
    }),
  );
};
