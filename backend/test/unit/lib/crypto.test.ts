import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SecretDecryptionError, decryptSecret, encryptSecret } from '../../../src/lib/crypto.js';

const key = randomBytes(32);

describe('chiffrement des secrets (AES-256-GCM)', () => {
  it('chiffre puis déchiffre, sans laisser le secret en clair', () => {
    const encrypted = encryptSecret('0123456789abcdef0123456789abcdef', key);
    expect(encrypted).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(encrypted).not.toContain('0123456789abcdef');
    expect(decryptSecret(encrypted, key)).toBe('0123456789abcdef0123456789abcdef');
  });

  it('produit un résultat différent à chaque chiffrement (IV aléatoire)', () => {
    expect(encryptSecret('secret', key)).not.toBe(encryptSecret('secret', key));
  });

  it('refuse une autre clé ou une donnée altérée', () => {
    const encrypted = encryptSecret('secret', key);
    expect(() => decryptSecret(encrypted, randomBytes(32))).toThrow(SecretDecryptionError);

    const parts = encrypted.split(':');
    const data = Buffer.from(parts[3] ?? '', 'base64');
    data[0] = (data[0] ?? 0) ^ 0xff;
    expect(() => decryptSecret([parts[0], parts[1], parts[2], data.toString('base64')].join(':'), key)).toThrow(
      SecretDecryptionError,
    );
    expect(() => decryptSecret('format-inconnu', key)).toThrow(SecretDecryptionError);
  });

  it('exige une clé de 32 octets', () => {
    expect(() => encryptSecret('secret', randomBytes(16))).toThrow(RangeError);
  });
});
