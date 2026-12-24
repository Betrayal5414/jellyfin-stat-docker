import type { ApiMessageKey, ApiMessageParams } from '@contracts';
import { serverMessage } from '../http/messages.js';

/** Erreur métier connue : sa clé (traduite par l'interface) et ses valeurs ; message en anglais. */
export class MessageError extends Error {
  constructor(
    readonly key: ApiMessageKey,
    readonly params?: ApiMessageParams,
    options?: ErrorOptions,
  ) {
    super(serverMessage(key, params), options);
  }
}
