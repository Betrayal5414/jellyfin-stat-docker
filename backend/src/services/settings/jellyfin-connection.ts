import { z } from 'zod';
import { decryptSecret, encryptSecret } from '../../lib/crypto.js';
import type { SettingsRepository } from '../../repositories/settings.repository.js';

/** Lecture et écriture de paramètres (la table app_settings en production). */
export type SettingsStore = Pick<SettingsRepository, 'get' | 'set'>;

/** Clé du paramètre de connexion Jellyfin dans app_settings. */
export const JELLYFIN_CONNECTION_SETTING = 'jellyfin.connection';

/**
 * Valeur stockée : l'URL en clair, la clé API chiffrée (AES-256-GCM, APP_SECRET_KEY).
 * La clé API n'est jamais renvoyée par l'API REST ni écrite dans les logs.
 */
const storedSchema = z
  .object({ url: z.url(), apiKeyEncrypted: z.string().optional(), updatedAt: z.string().optional() })
  .loose();

export type JellyfinConnectionSource = 'database' | 'none';

export interface JellyfinConnectionDescription {
  url: string | null;
  hasApiKey: boolean;
  source: JellyfinConnectionSource;
  updatedAt: string | null;
}

export interface ResolvedJellyfinConnection {
  url: string;
  apiKey: string;
  source: Exclude<JellyfinConnectionSource, 'none'>;
}

/**
 * Connexion au serveur Jellyfin, saisie dans l'application (assistant de premier lancement, puis
 * Paramètres → Jellyfin) et enregistrée en base.
 */

export class JellyfinConnectionError extends Error {
  constructor(
    readonly code: 'JELLYFIN_NOT_CONFIGURED' | 'JELLYFIN_API_KEY_MISSING' | 'JELLYFIN_API_KEY_UNREADABLE',
    message: string,
  ) {
    super(message);
    this.name = 'JellyfinConnectionError';
  }
}

export class JellyfinConnectionService {
  constructor(
    private readonly settings: SettingsStore,
    private readonly secretKey: Buffer,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async readStored() {
    const parsed = storedSchema.safeParse(await this.settings.get(JELLYFIN_CONNECTION_SETTING));
    return parsed.success ? parsed.data : null;
  }

  async describe(): Promise<JellyfinConnectionDescription> {
    const stored = await this.readStored();
    if (stored) {
      return { url: stored.url, hasApiKey: Boolean(stored.apiKeyEncrypted), source: 'database', updatedAt: stored.updatedAt ?? null };
    }
    return { url: null, hasApiKey: false, source: 'none', updatedAt: null };
  }

  /** URL et clé API en clair, pour le backend uniquement. */
  async getConnection(): Promise<ResolvedJellyfinConnection> {
    const stored = await this.readStored();
    if (stored) {
      if (!stored.apiKeyEncrypted) {
        throw new JellyfinConnectionError('JELLYFIN_API_KEY_MISSING', 'Aucune clé API Jellyfin enregistrée.');
      }
      try {
        return { url: stored.url, apiKey: decryptSecret(stored.apiKeyEncrypted, this.secretKey), source: 'database' };
      } catch {
        throw new JellyfinConnectionError(
          'JELLYFIN_API_KEY_UNREADABLE',
          'La clé API enregistrée ne peut pas être déchiffrée (APP_SECRET_KEY modifiée ?). Saisissez-la à nouveau.',
        );
      }
    }
    throw new JellyfinConnectionError('JELLYFIN_NOT_CONFIGURED', "Le serveur Jellyfin n'est pas configuré.");
  }

  /** Enregistre l'URL et, si fournie, une nouvelle clé API. Sans nouvelle clé, la clé enregistrée est conservée. */
  async save(input: { url: string; apiKey?: string }): Promise<void> {
    let apiKey = input.apiKey;
    if (apiKey === undefined) {
      try {
        apiKey = (await this.getConnection()).apiKey;
      } catch {
        throw new JellyfinConnectionError('JELLYFIN_API_KEY_MISSING', 'Une clé API Jellyfin est requise.');
      }
    }
    await this.settings.set(JELLYFIN_CONNECTION_SETTING, {
      url: input.url,
      apiKeyEncrypted: encryptSecret(apiKey, this.secretKey),
      updatedAt: this.now().toISOString(),
    });
  }
}
