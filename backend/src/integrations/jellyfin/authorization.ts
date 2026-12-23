/**
 * En-tête d'autorisation Jellyfin. Seule forme acceptée par toutes les versions de 10.10 à 12.x :
 *   Authorization: MediaBrowser Client="…", Device="…", DeviceId="…", Version="…"[, Token="…"]
 * Jellyfin décode chaque valeur comme une URL : elles sont donc encodées avec encodeURIComponent.
 */

export interface JellyfinClientIdentity {
  client: string;
  device: string;
  deviceId: string;
  version: string;
}

export function buildAuthorizationHeader(identity: JellyfinClientIdentity, token?: string): string {
  const fields: [string, string][] = [
    ['Client', identity.client],
    ['Device', identity.device],
    ['DeviceId', identity.deviceId],
    ['Version', identity.version],
  ];
  if (token !== undefined) fields.push(['Token', token]);
  return `MediaBrowser ${fields.map(([name, value]) => `${name}="${encodeURIComponent(value)}"`).join(', ')}`;
}

/** Concatène l'URL du serveur (avec ou sans « / » final, avec ou sans sous-chemin) et un chemin d'API. */
export function jellyfinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Jellyfin sérialise ses identifiants sans tirets ; on normalise toute autre forme (GUID avec tirets, majuscules). */
export function normalizeJellyfinId(id: string): string {
  return id.replaceAll('-', '').toLowerCase();
}
