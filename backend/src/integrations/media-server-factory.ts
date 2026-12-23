import type { DataSource } from '../config/env.js';
import { APP_NAME, APP_VERSION } from '../version.js';
import { DemoClient } from './demo/demo-client.js';
import type { JellyfinClientIdentity } from './jellyfin/authorization.js';
import { JellyfinHttpClient, type JellyfinConnection, type JellyfinHttpOptions } from './jellyfin/http-client.js';
import { JellyfinClient } from './jellyfin/jellyfin-client.js';
import type { MediaServerClient } from './media-server.js';

/**
 * Identité du backend auprès de Jellyfin. Le DeviceId fixe permet de reconnaître (et d'ignorer)
 * la session que le backend crée lui-même côté Jellyfin.
 */
export const BACKEND_JELLYFIN_IDENTITY: JellyfinClientIdentity = {
  client: APP_NAME,
  device: `${APP_NAME} (backend)`,
  deviceId: 'jellyfin-stat-backend',
  version: APP_VERSION,
};

export function createJellyfinClient(connection: JellyfinConnection, options?: JellyfinHttpOptions): MediaServerClient {
  return new JellyfinClient(new JellyfinHttpClient(connection, BACKEND_JELLYFIN_IDENTITY, options));
}

/**
 * Source de données selon DATA_SOURCE : `demo` n'a besoin d'aucune connexion ; `jellyfin`
 * utilise la connexion enregistrée (résolue à chaque appel pour suivre les changements de paramètres).
 */
export function createMediaServerClientProvider(
  dataSource: DataSource,
  resolveConnection: () => Promise<JellyfinConnection>,
  now?: () => Date,
): () => Promise<MediaServerClient> {
  if (dataSource === 'demo') {
    const demo = new DemoClient(now);
    return async () => demo;
  }
  return async () => createJellyfinClient(await resolveConnection());
}
