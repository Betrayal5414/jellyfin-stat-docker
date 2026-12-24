import type { ApiMessageKey, ApiMessageParams } from '@contracts';
import type { z } from 'zod';
import { MessageError } from '../../lib/message-error.js';
import { buildAuthorizationHeader, jellyfinUrl, type JellyfinClientIdentity } from './authorization.js';

/**
 * Appels HTTP authentifiés vers l'API Jellyfin (clé API dans l'en-tête Authorization, jamais
 * dans l'URL afin qu'elle n'apparaisse dans aucun journal). Délai maximal par requête et nouvelles
 * tentatives limitées aux erreurs passagères (réseau, délai dépassé, 5xx, 429).
 */

export type JellyfinErrorKind = 'unavailable' | 'unauthorized' | 'not_found' | 'unexpected_response';

export class JellyfinApiError extends MessageError {
  constructor(
    readonly kind: JellyfinErrorKind,
    key: ApiMessageKey,
    params?: ApiMessageParams,
    readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(key, params, options);
    this.name = 'JellyfinApiError';
  }
}

export interface JellyfinConnection {
  url: string;
  apiKey: string;
}

export interface JellyfinHttpOptions {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export type QueryValue = string | number | boolean | Date | readonly string[] | undefined;

function serializeQuery(query: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (value instanceof Date) params.set(name, value.toISOString());
    else if (Array.isArray(value)) params.set(name, value.join(','));
    else params.set(name, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class JellyfinHttpClient {
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly connection: JellyfinConnection,
    private readonly identity: JellyfinClientIdentity,
    options: JellyfinHttpOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retries = options.retries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 500;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async get<T>(path: string, query: Record<string, QueryValue>, schema: z.ZodType<T>): Promise<T> {
    const url = jellyfinUrl(this.connection.url, path) + serializeQuery(query);
    let lastError: JellyfinApiError | undefined;

    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      if (attempt > 0) await this.sleep(this.retryDelayMs * 3 ** (attempt - 1));
      try {
        return await this.attempt(url, path, schema);
      } catch (error) {
        if (!(error instanceof JellyfinApiError) || error.kind !== 'unavailable') throw error;
        lastError = error;
      }
    }
    throw lastError ?? new JellyfinApiError('unavailable', 'jellyfin.unreachable');
  }

  /**
   * Contenu binaire (images). Une seule tentative : une image manquante ou lente ne doit pas
   * retarder l'affichage (le navigateur affiche une image de repli). Taille plafonnée.
   */
  async getBinary(path: string, query: Record<string, QueryValue>, maxBytes: number): Promise<{ contentType: string; data: Buffer }> {
    const url = jellyfinUrl(this.connection.url, path) + serializeQuery(query);
    const response = await this.request(url, 'image/*');
    this.checkStatus(response, path);
    const contentType = response.headers.get('content-type') ?? '';
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > maxBytes) throw new JellyfinApiError('unexpected_response', 'jellyfin.imageTooLarge', { path }, response.status);
    let data: Buffer;
    try {
      data = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw new JellyfinApiError('unavailable', 'jellyfin.unreachable', undefined, undefined, { cause: error });
    }
    if (data.length > maxBytes) throw new JellyfinApiError('unexpected_response', 'jellyfin.imageTooLarge', { path }, response.status);
    return { contentType, data };
  }

  private async request(url: string, accept: string): Promise<Response> {
    try {
      return await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: accept,
          Authorization: buildAuthorizationHeader(this.identity, this.connection.apiKey),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new JellyfinApiError('unavailable', 'jellyfin.unreachable', undefined, undefined, { cause: error });
    }
  }

  private checkStatus(response: Response, path: string): void {
    if (response.status === 401 || response.status === 403) {
      throw new JellyfinApiError('unauthorized', 'jellyfin.apiKeyRejected', undefined, response.status);
    }
    if (response.status === 404) {
      throw new JellyfinApiError('not_found', 'jellyfin.notFound', { path }, 404);
    }
    if (response.status === 429 || response.status >= 500) {
      throw new JellyfinApiError('unavailable', 'jellyfin.httpError', { status: response.status }, response.status);
    }
    if (!response.ok) {
      throw new JellyfinApiError('unexpected_response', 'jellyfin.unexpectedStatus', { status: response.status }, response.status);
    }
  }

  private async attempt<T>(url: string, path: string, schema: z.ZodType<T>): Promise<T> {
    const response = await this.request(url, 'application/json');
    this.checkStatus(response, path);

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new JellyfinApiError('unexpected_response', 'jellyfin.unreadableResponse', { path }, response.status, { cause: error });
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new JellyfinApiError('unexpected_response', 'jellyfin.unexpectedFormat', { path }, response.status, {
        cause: parsed.error,
      });
    }
    return parsed.data;
  }
}
