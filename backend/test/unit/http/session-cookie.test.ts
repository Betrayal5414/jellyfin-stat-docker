import type { Response } from 'express';
import { describe, expect, it } from 'vitest';
import { SessionCookie } from '../../../src/http/session-cookie.js';

/** Réponse minimale : la requête d'origine (HTTPS ou non) et les en-têtes ajoutés. */
function response(secureRequest: boolean) {
  const headers: string[] = [];
  const res = { req: { secure: secureRequest }, append: (_name: string, value: string) => void headers.push(value) };
  return { res: res as unknown as Response, headers };
}

describe('cookie de session', () => {
  it('toujours Secure sur un serveur derrière son proxy HTTPS', () => {
    const { res, headers } = response(false);
    new SessionCookie('', true).write(res, 'jeton', 60);
    expect(headers[0]).toContain('Secure');
  });

  it('jamais Secure en développement', () => {
    const { res, headers } = response(true);
    new SessionCookie('', false).write(res, 'jeton', 60);
    expect(headers[0]).not.toContain('Secure');
  });

  it('en Docker, Secure seulement pour une requête HTTPS (http://machine:3000 doit pouvoir se connecter)', () => {
    const http = response(false);
    new SessionCookie('', 'request').write(http.res, 'jeton', 60);
    expect(http.headers[0]).not.toContain('Secure');
    const https = response(true);
    new SessionCookie('', 'request').write(https.res, 'jeton', 60);
    expect(https.headers[0]).toContain('Secure');
    const cleared = response(true);
    new SessionCookie('', 'request').clear(cleared.res);
    expect(cleared.headers[0]).toContain('Secure');
  });
});
