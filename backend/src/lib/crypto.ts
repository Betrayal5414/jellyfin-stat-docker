import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Chiffrement des secrets stockés en base (clé API Jellyfin) : AES-256-GCM, authentifié.
 * Format : `v1:<iv base64>:<tag base64>:<texte chiffré base64>`.
 * La clé (APP_SECRET_KEY, 32 octets) ne quitte jamais le fichier `.env`.
 */

const FORMAT_VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export class SecretDecryptionError extends Error {
  constructor(message = 'Secret illisible : clé de chiffrement différente ou donnée altérée.') {
    super(message);
    this.name = 'SecretDecryptionError';
  }
}

function assertKey(key: Buffer): void {
  if (key.length !== KEY_BYTES) {
    throw new RangeError(`La clé de chiffrement doit faire ${KEY_BYTES} octets.`);
  }
}

export function encryptSecret(plainText: string, key: Buffer): string {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [FORMAT_VERSION, iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}

export function decryptSecret(encoded: string, key: Buffer): string {
  assertKey(key);
  const [version, iv, tag, data] = encoded.split(':');
  if (version !== FORMAT_VERSION || !iv || !tag || data === undefined) {
    throw new SecretDecryptionError('Format de secret inconnu.');
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new SecretDecryptionError();
  }
}
