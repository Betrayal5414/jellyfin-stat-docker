import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../../src/lib/password.js';

const FAST = { N: 2 ** 10, r: 8, p: 1, keyLength: 64 };

describe('empreintes scrypt', () => {
  it('produit le format scrypt$N$r$p$sel$empreinte et vérifie le bon mot de passe', async () => {
    const hash = await hashPassword('correct horse battery staple', FAST);
    expect(hash).toMatch(/^scrypt\$1024\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true);
    expect(await verifyPassword('mauvais', hash)).toBe(false);
  });

  it('utilise un sel aléatoire : deux empreintes du même mot de passe diffèrent', async () => {
    expect(await hashPassword('identique', FAST)).not.toBe(await hashPassword('identique', FAST));
  });

  it('renvoie false pour une empreinte mal formée ou des paramètres hors limites', async () => {
    for (const encoded of ['', 'en-clair', 'scrypt$abc', 'scrypt$1000$8$1$c2Fs$aGFzaA==', `scrypt$${2 ** 24}$8$1$c2Fs$aGFzaGhhc2hoYXNoaGFzaA==`]) {
      expect(await verifyPassword('x', encoded)).toBe(false);
    }
  });

  it('refuse un mot de passe vide', async () => {
    await expect(hashPassword('', FAST)).rejects.toThrow(RangeError);
  });
});
