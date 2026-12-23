import type { Request, Response } from 'express';
import { parseCookieHeader, serializeClearedCookie, serializeSessionCookie } from './cookies.js';

export const SESSION_COOKIE_NAME = 'jfs_session';

/**
 * Attribut `Secure` du cookie : toujours (serveur derrière son proxy HTTPS), jamais (développement), ou selon
 * la requête (`request`, image Docker : joignable en `http://machine:3000` comme derrière un proxy HTTPS ; un
 * navigateur refuse d'enregistrer un cookie `Secure` reçu en HTTP).
 */
export type CookieSecurity = boolean | 'request';

/** Gestion du cookie de session pour un chemin de publication donné (BASE_PATH). */
export class SessionCookie {
  private readonly path: string;

  constructor(
    basePath: string,
    private readonly security: CookieSecurity,
  ) {
    this.path = basePath === '' ? '/' : basePath;
  }

  private secure(res: Response): boolean {
    return this.security === 'request' ? res.req.secure : this.security;
  }

  read(req: Request): string | null {
    return parseCookieHeader(req.headers.cookie).get(SESSION_COOKIE_NAME) || null;
  }

  write(res: Response, token: string, maxAgeSeconds: number): void {
    res.append(
      'Set-Cookie',
      serializeSessionCookie(SESSION_COOKIE_NAME, token, { path: this.path, secure: this.secure(res), maxAgeSeconds }),
    );
  }

  clear(res: Response): void {
    res.append('Set-Cookie', serializeClearedCookie(SESSION_COOKIE_NAME, { path: this.path, secure: this.secure(res) }));
  }
}
