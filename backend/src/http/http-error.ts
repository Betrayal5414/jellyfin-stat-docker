import type { ApiErrorCode, ApiMessageKey, ApiMessageParams } from '@contracts';
import { serverMessage } from './messages.js';

export interface HttpErrorOptions {
  params?: ApiMessageParams;
  details?: unknown;
  headers?: Readonly<Record<string, string>>;
}

/** Erreur HTTP métier, convertie au format `ApiErrorBody` par le gestionnaire d'erreurs (message en anglais). */
export class HttpError extends Error {
  readonly params?: ApiMessageParams;
  readonly details?: unknown;
  readonly headers: Readonly<Record<string, string>>;

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    readonly key: ApiMessageKey,
    options: HttpErrorOptions = {},
  ) {
    super(serverMessage(key, options.params));
    this.name = 'HttpError';
    this.params = options.params;
    this.details = options.details;
    this.headers = options.headers ?? {};
  }
}
