/** Lecture et écriture minimales de cookies (évite une dépendance supplémentaire). */

export function parseCookieHeader(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const rawValue = part.slice(index + 1).trim();
    if (!name || cookies.has(name)) continue;
    try {
      cookies.set(name, decodeURIComponent(rawValue));
    } catch {
      // Valeur mal encodée : ignorée.
    }
  }
  return cookies;
}

export interface CookieOptions {
  path: string;
  secure: boolean;
  maxAgeSeconds: number;
}

/** Cookie de session : HttpOnly et SameSite=Strict, toujours. */
export function serializeSessionCookie(name: string, value: string, options: CookieOptions): string {
  const attributes = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (options.secure) attributes.push('Secure');
  return attributes.join('; ');
}

export function serializeClearedCookie(name: string, options: Omit<CookieOptions, 'maxAgeSeconds'>): string {
  return serializeSessionCookie(name, '', { ...options, maxAgeSeconds: 0 });
}
