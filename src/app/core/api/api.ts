import { HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import type { ApiErrorBody, ApiErrorCode, ApiMessageKey, ApiMessageParams } from '@contracts';
import { API_MESSAGES } from './api-messages';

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
  if (!(error instanceof HttpErrorResponse)) return $localize`Une erreur inattendue est survenue.`;
  if (error.status === 0) return $localize`Le serveur ne répond pas. Vérifiez votre connexion ou que le backend est démarré.`;
  if (isApiErrorBody(error.error)) return translatedMessage(error.error.error);
  if (error.status >= 500) return $localize`Le serveur a rencontré une erreur. Réessayez dans un instant.`;
  return $localize`La requête a échoué (code ${error.status}:status:).`;
}

/** Explication du suivi en direct, dans la langue de l'interface (`null` si aucune). */
export function realtimeDetail(realtime: { detail: string | null; detailKey?: ApiMessageKey; detailParams?: ApiMessageParams }): string | null {
  return realtime.detail === null ? null : translatedMessage({ key: realtime.detailKey, params: realtime.detailParams, message: realtime.detail });
}

/** Avertissements du test de connexion Jellyfin, dans la langue de l'interface. */
export function connectionWarnings(result: { warnings: string[]; warningDetails?: { key: ApiMessageKey; params?: ApiMessageParams }[] }): string[] {
  return result.warnings.map((message, index) => translatedMessage({ ...result.warningDetails?.[index], message }));
}

/** Traduction d'un message connu du serveur ; sinon (erreur technique, clé d'un serveur plus récent) son texte. */
export function translatedMessage(error: { key?: ApiMessageKey; params?: ApiMessageParams; message: string }): string {
  const translate = error.key && Object.hasOwn(API_MESSAGES, error.key) ? API_MESSAGES[error.key] : null;
  return translate ? translate(error.params ?? {}) : error.message;
}

/** Erreur d'une restauration dans la langue de l'interface ; `null` sans erreur. */
export function restoreErrorText(restore: { error: string | null; errorKey?: ApiMessageKey; errorParams?: ApiMessageParams }): string | null {
  return restore.error === null ? null : translatedMessage({ key: restore.errorKey, params: restore.errorParams, message: restore.error });
}
