import { HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import type { ApiErrorBody, ApiErrorCode } from '@contracts';

/**
 * Accès à l'API du backend. Les adresses sont relatives (`api/v1/...`) : elles se résolvent par
 * rapport au `<base href>` (`/` en développement, `/jellyfin-stat/` en production). En
 * développement, `ng serve` relaie `/api` vers le backend (proxy.conf.json).
 */
export const API_BASE = 'api/v1';

export const apiUrl = (path: string) => `${API_BASE}/${path.replace(/^\/+/, '')}`;

/** Erreur gérée par l'appelant : pas de notification automatique. */
export const SILENT_ERRORS = new HttpContextToken<boolean>(() => false);
/** Un 401 ne renvoie pas vers la page de connexion (vérification de session, connexion elle-même). */
export const SKIP_AUTH_REDIRECT = new HttpContextToken<boolean>(() => false);

/** Contexte des appels dont l'appelant gère lui-même toutes les erreurs. */
export const handledByCaller = () => new HttpContext().set(SILENT_ERRORS, true).set(SKIP_AUTH_REDIRECT, true);

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'object' &&
    value.error !== null &&
    'code' in value.error &&
    typeof value.error.code === 'string'
  );
}

/** Code d'erreur de l'API (`null` si la réponse n'en contient pas : réseau, proxy…). */
export function apiErrorCode(error: unknown): ApiErrorCode | null {
  return error instanceof HttpErrorResponse && isApiErrorBody(error.error) ? error.error.error.code : null;
}

/** Message lisible pour une erreur d'appel à l'API. */
export function apiErrorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) return 'Une erreur inattendue est survenue.';
  if (error.status === 0) return 'Le serveur ne répond pas. Vérifiez votre connexion ou que le backend est démarré.';
  if (isApiErrorBody(error.error)) return error.error.error.message;
  if (error.status >= 500) return 'Le serveur a rencontré une erreur. Réessayez dans un instant.';
  return `La requête a échoué (code ${error.status}).`;
}
