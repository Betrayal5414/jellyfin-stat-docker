import { describe, expect, it } from 'vitest';
import { JellyfinApiError } from '../../../src/integrations/jellyfin/http-client.js';
import type { MediaServerClient } from '../../../src/integrations/media-server.js';
import { testJellyfinConnection } from '../../../src/services/settings/jellyfin-connection-tester.js';

const connection = { url: 'http://jellyfin.test', apiKey: 'x'.repeat(32) };

function client(version: string | Error): () => MediaServerClient {
  return () =>
    ({
      getServerInfo: async () => {
        if (version instanceof Error) throw version;
        return { serverId: 'id', serverName: 'Maison', version };
      },
      getUsers: async () => [{}, {}],
    }) as unknown as MediaServerClient;
}

describe('test de connexion Jellyfin : clés des messages', () => {
  it('donne la clé de l’avertissement d’une version trop ancienne', async () => {
    const result = await testJellyfinConnection(connection, client('10.8.13'), () => 0);
    expect(result).toMatchObject({
      ok: true,
      warnings: ['Unsupported Jellyfin version (10.8.13): 10.10 minimum.'],
      warningDetails: [{ key: 'jellyfinTest.unsupportedVersion', params: { version: '10.8.13' } }],
    });
  });

  it('donne la clé d’une clé API refusée', async () => {
    const result = await testJellyfinConnection(connection, client(new JellyfinApiError('unauthorized', 'jellyfin.apiKeyRejected', undefined, 401)), () => 0);
    expect(result).toEqual({ ok: false, error: { code: 'JELLYFIN_INVALID_API_KEY', key: 'jellyfinTest.invalidApiKey', message: 'API key rejected by Jellyfin.' } });
  });
});
