import { createHash, randomBytes } from 'node:crypto';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Jeton aléatoire opaque (encodage base64url, utilisable tel quel dans un cookie). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}
