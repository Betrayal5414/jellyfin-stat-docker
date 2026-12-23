import type { ApiErrorCode } from '@contracts';

/** Erreur HTTP métier, convertie au format `ApiErrorBody` par le gestionnaire d'erreurs. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
