import { describe, expect, it } from 'vitest';
import { parseCookieHeader, serializeClearedCookie, serializeSessionCookie } from '../../../src/http/cookies.js';

describe('cookies', () => {
  it("lit l'en-tête Cookie, garde la première occurrence et ignore les valeurs mal encodées", () => {
    const cookies = parseCookieHeader('a=1; jfs_session=abc%2Bdef; a=2; vide=; casse=%E0%A4%A; sans-egal');
    expect(cookies.get('a')).toBe('1');
    expect(cookies.get('jfs_session')).toBe('abc+def');
    expect(cookies.get('vide')).toBe('');
    expect(cookies.has('casse')).toBe(false);
    expect(parseCookieHeader(undefined).size).toBe(0);
  });

  it('produit un cookie de session HttpOnly et SameSite=Strict', () => {
    expect(serializeSessionCookie('jfs_session', 'jeton', { path: '/jellyfin-stat', secure: true, maxAgeSeconds: 3600 })).toBe(
      'jfs_session=jeton; Path=/jellyfin-stat; Max-Age=3600; HttpOnly; SameSite=Strict; Secure',
    );
    expect(serializeSessionCookie('jfs_session', 'jeton', { path: '/', secure: false, maxAgeSeconds: 10 })).not.toContain('Secure');
  });

  it('efface un cookie avec Max-Age=0', () => {
    expect(serializeClearedCookie('jfs_session', { path: '/', secure: false })).toBe(
      'jfs_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict',
    );
  });
});
