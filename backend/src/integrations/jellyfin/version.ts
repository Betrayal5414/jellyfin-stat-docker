/**
 * Capacités selon la version du serveur Jellyfin (vérifiées dans le code source de Jellyfin) :
 * - 10.10 minimum pris en charge (en-tête `Authorization: MediaBrowser Token=…`) ;
 * - WebSocket `SessionsStart` utilisable avec une clé API à partir de 10.11
 *   (en 10.10, une erreur côté serveur est probable : repli sur le polling de /Sessions).
 */

export interface JellyfinCapabilities {
  supported: boolean;
  sessionsWebSocket: boolean;
}

export function parseVersion(version: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

function atLeast(version: [number, number, number], major: number, minor: number): boolean {
  return version[0] > major || (version[0] === major && version[1] >= minor);
}

export function capabilitiesFor(version: string): JellyfinCapabilities {
  const parsed = parseVersion(version);
  if (!parsed) return { supported: false, sessionsWebSocket: false };
  return { supported: atLeast(parsed, 10, 10), sessionsWebSocket: atLeast(parsed, 10, 11) };
}
