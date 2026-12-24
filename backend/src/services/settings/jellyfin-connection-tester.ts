import type { ApiMessageKey, ApiMessageParams, JellyfinTestResponse } from '@contracts';
import type { JellyfinConnection } from '../../integrations/jellyfin/http-client.js';
import { JellyfinApiError } from '../../integrations/jellyfin/http-client.js';
import { capabilitiesFor } from '../../integrations/jellyfin/version.js';
import { serverMessage } from '../../http/messages.js';
import type { MediaServerClient } from '../../integrations/media-server.js';

/** Avertissements : texte anglais et clé de chacun, dans le même ordre. */
function warningsOf(details: { key: ApiMessageKey; params?: ApiMessageParams }[]) {
  return { warnings: details.map(({ key, params }) => serverMessage(key, params)), warningDetails: details };
}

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
      ...warningsOf(capabilities.supported ? [] : [{ key: 'jellyfinTest.unsupportedVersion', params: { version: info.version || '?' } }]),
    };
  } catch (error) {
    if (error instanceof JellyfinApiError) {
      switch (error.kind) {
        case 'unauthorized':
          return { ok: false, error: { code: 'JELLYFIN_INVALID_API_KEY', key: 'jellyfinTest.invalidApiKey', message: serverMessage('jellyfinTest.invalidApiKey') } };
        case 'unavailable':
          return { ok: false, error: { code: 'JELLYFIN_UNAVAILABLE', key: 'jellyfinTest.unavailable', message: serverMessage('jellyfinTest.unavailable') } };
        case 'not_found':
        case 'unexpected_response':
          return {
            ok: false,
            error: {
              code: 'JELLYFIN_UNEXPECTED_RESPONSE',
              key: 'jellyfinTest.unexpectedResponse',
              message: serverMessage('jellyfinTest.unexpectedResponse'),
            },
          };
      }
    }
    throw error;
  }
}
