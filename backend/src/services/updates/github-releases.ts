import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

/**
 * Lecture des Releases d'un dépôt GitHub (privé : jeton à portée limitée, permission « Contents » en
 * lecture) et téléchargement de leurs fichiers joints. API REST v3 :
 * GET /repos/{dépôt}/releases/latest, GET /repos/{dépôt}/releases/assets/{id}.
 */

const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
/** Nom envoyé à GitHub (exigé par l'API) : générique, sans rien qui identifie l'installation. */
const USER_AGENT = 'Jellyfin-Stat';

export interface GithubReleaseAsset {
  id: number;
  name: string;
  size: number;
}

export interface GithubRelease {
  tag: string;
  body: string;
  publishedAt: string | null;
  htmlUrl: string;
  assets: GithubReleaseAsset[];
}

export type GithubErrorCode = 'unauthorized' | 'not_found' | 'rate_limited' | 'network' | 'too_large' | 'unexpected';

export class GithubReleasesError extends Error {
  constructor(
    readonly code: GithubErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'GithubReleasesError';
  }
}

export interface GithubReleasesClient {
  /** Dernière Release publiée (ni brouillon, ni préversion) ; `null` si le dépôt n'en a aucune. */
  latest(repository: string, token: string | null): Promise<GithubRelease | null>;
  /** Petit fichier joint (empreinte, signature), en mémoire. */
  fetchAsset(repository: string, token: string, assetId: number, maxBytes: number): Promise<Buffer>;
  /** Gros fichier joint (archive), écrit dans `destination` ; renvoie sa taille et son empreinte SHA-256. */
  downloadAsset(repository: string, token: string, assetId: number, destination: string, maxBytes: number): Promise<{ bytes: number; sha256: string }>;
}

type Fetch = typeof fetch;

function errorFor(status: number): GithubReleasesError {
  if (status === 401) return new GithubReleasesError('unauthorized', 'GitHub refuse le jeton (invalide, expiré ou révoqué).');
  if (status === 403 || status === 429) return new GithubReleasesError('rate_limited', 'GitHub refuse la demande (limite atteinte ou jeton sans la permission « Contents »).');
  if (status === 404) return new GithubReleasesError('not_found', 'Dépôt introuvable, ou le jeton ne donne pas accès à ce dépôt.');
  return new GithubReleasesError('unexpected', `Réponse inattendue de GitHub (${status}).`);
}

export class HttpGithubReleasesClient implements GithubReleasesClient {
  constructor(
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs = 30_000,
    private readonly downloadTimeoutMs = 15 * 60_000,
  ) {}

  /** Sans jeton (`null`) : dépôt public, lu sans en-tête `Authorization`. */
  private headers(token: string | null, accept: string): Record<string, string> {
    return { Accept: accept, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'User-Agent': USER_AGENT, 'X-GitHub-Api-Version': API_VERSION };
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(url, init);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new GithubReleasesError('network', `GitHub injoignable : ${reason}`);
    }
  }

  async latest(repository: string, token: string | null): Promise<GithubRelease | null> {
    const response = await this.request(`${API}/repos/${repository}/releases/latest`, {
      headers: this.headers(token, 'application/vnd.github+json'),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    // 404 sur /releases/latest : soit aucune Release, soit pas d'accès. On distingue par le dépôt.
    if (response.status === 404) {
      const repo = await this.request(`${API}/repos/${repository}`, {
        headers: this.headers(token, 'application/vnd.github+json'),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (repo.ok) return null;
      throw errorFor(repo.status);
    }
    if (!response.ok) throw errorFor(response.status);
    const body = (await response.json()) as {
      tag_name?: unknown;
      body?: unknown;
      published_at?: unknown;
      html_url?: unknown;
      assets?: { id?: unknown; name?: unknown; size?: unknown }[];
    };
    if (typeof body.tag_name !== 'string') throw new GithubReleasesError('unexpected', 'Release sans étiquette.');
    return {
      tag: body.tag_name,
      body: typeof body.body === 'string' ? body.body : '',
      publishedAt: typeof body.published_at === 'string' ? body.published_at : null,
      htmlUrl: typeof body.html_url === 'string' ? body.html_url : '',
      assets: (body.assets ?? []).flatMap((asset) =>
        typeof asset.id === 'number' && typeof asset.name === 'string'
          ? [{ id: asset.id, name: asset.name, size: typeof asset.size === 'number' ? asset.size : 0 }]
          : [],
      ),
    };
  }

  /**
   * Corps d'un fichier joint. GitHub répond par le fichier lui-même, ou par une redirection vers son
   * stockage : celle-ci est suivie à la main, **sans** le jeton (il ne doit pas quitter api.github.com).
   */
  private async assetBody(repository: string, token: string, assetId: number, timeoutMs: number): Promise<Response> {
    const signal = AbortSignal.timeout(timeoutMs);
    let response = await this.request(`${API}/repos/${repository}/releases/assets/${assetId}`, {
      headers: this.headers(token, 'application/octet-stream'),
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || !location.startsWith('https://')) throw new GithubReleasesError('unexpected', 'Redirection de GitHub invalide.');
      response = await this.request(location, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream' }, signal });
    }
    if (!response.ok || !response.body) throw errorFor(response.status);
    return response;
  }

  async fetchAsset(repository: string, token: string, assetId: number, maxBytes: number): Promise<Buffer> {
    const response = await this.assetBody(repository, token, assetId, this.timeoutMs);
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw new GithubReleasesError('too_large', 'Fichier joint plus gros que prévu.');
    return data;
  }

  async downloadAsset(repository: string, token: string, assetId: number, destination: string, maxBytes: number): Promise<{ bytes: number; sha256: string }> {
    const response = await this.assetBody(repository, token, assetId, this.downloadTimeoutMs);
    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          callback(new GithubReleasesError('too_large', 'Archive plus grosse que la limite autorisée.'));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as WebReadableStream), meter, createWriteStream(destination));
    return { bytes, sha256: hash.digest('hex') };
  }
}
