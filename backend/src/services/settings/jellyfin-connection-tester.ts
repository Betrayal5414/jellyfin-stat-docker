import type { JellyfinTestResponse } from '@contracts';
import type { JellyfinConnection } from '../../integrations/jellyfin/http-client.js';
import { JellyfinApiError } from '../../integrations/jellyfin/http-client.js';
import { capabilitiesFor } from '../../integrations/jellyfin/version.js';
import type { MediaServerClient } from '../../integrations/media-server.js';

/**
 * Test d'une connexion Jellyfin : `/System/Info` (version, identifiant) puis `/Users`
 * (vérifie que la clé API a des droits suffisants). Le résultat est toujours renvoyé, même en échec.
 */
export async function testJellyfinConnection(
  connection: JellyfinConnection,
  createClient: (connection: JellyfinConnection) => MediaServerClient,
  clock: () => number = () => performance.now(),
): Promise<JellyfinTestResponse> {
  const client = createClient(connection);
  const startedAt = clock();
  try {
    const info = await client.getServerInfo();
    const users = await client.getUsers();
    const capabilities = capabilitiesFor(info.version);
    return {
      ok: true,
      latencyMs: Math.round(clock() - startedAt),
      server: { id: info.serverId, name: info.serverName, version: info.version },
      userCount: users.length,
      capabilities,
      warnings: capabilities.supported
        ? []
        : [`Version de Jellyfin non prise en charge (${info.version || 'inconnue'}) : 10.10 minimum.`],
    };
  } catch (error) {
    if (error instanceof JellyfinApiError) {
      switch (error.kind) {
        case 'unauthorized':
          return { ok: false, error: { code: 'JELLYFIN_INVALID_API_KEY', message: 'Clé API refusée par Jellyfin.' } };
        case 'unavailable':
          return { ok: false, error: { code: 'JELLYFIN_UNAVAILABLE', message: 'Jellyfin est injoignable à cette adresse.' } };
        case 'not_found':
        case 'unexpected_response':
          return {
            ok: false,
            error: {
              code: 'JELLYFIN_UNEXPECTED_RESPONSE',
              message: "Cette adresse ne répond pas comme un serveur Jellyfin (vérifiez l'URL et son sous-chemin, ex. /jellyfin).",
            },
          };
      }
    }
    throw error;
  }
}
