import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  JELLYFIN_CONNECTION_SETTING,
  JellyfinConnectionError,
  JellyfinConnectionService,
  type SettingsStore,
} from '../../../src/services/settings/jellyfin-connection.js';

function memoryStore(): SettingsStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (key) => data.get(key),
    set: async (key, value) => void data.set(key, JSON.parse(JSON.stringify(value))),
  };
}

const KEY = randomBytes(32);
const API_KEY = '0123456789abcdef0123456789abcdef';
const now = () => new Date('2026-11-23T12:00:00.000Z');

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof JellyfinConnectionError) return error.code;
    throw error;
  }
  return null;
}

describe('JellyfinConnectionService', () => {
  it("indique « aucune » configuration tant que rien n'est défini", async () => {
    const service = new JellyfinConnectionService(memoryStore(), KEY, now);
    expect(await service.describe()).toEqual({ url: null, hasApiKey: false, source: 'none', updatedAt: null });
    expect(await codeOf(service.getConnection())).toBe('JELLYFIN_NOT_CONFIGURED');
  });

  it('enregistre la clé chiffrée, jamais en clair, et la relit', async () => {
    const store = memoryStore();
    const service = new JellyfinConnectionService(store, KEY, now);
    await service.save({ url: 'https://jf.test/jellyfin', apiKey: API_KEY });

    expect(JSON.stringify(store.data.get(JELLYFIN_CONNECTION_SETTING))).not.toContain(API_KEY);
    expect(await service.describe()).toEqual({ url: 'https://jf.test/jellyfin', hasApiKey: true, source: 'database', updatedAt: '2026-11-23T12:00:00.000Z' });
    expect(await service.getConnection()).toEqual({ url: 'https://jf.test/jellyfin', apiKey: API_KEY, source: 'database' });
  });

  it("conserve la clé existante quand seule l'URL change, et l'exige s'il n'y en a aucune", async () => {
    const service = new JellyfinConnectionService(memoryStore(), KEY, now);
    expect(await codeOf(service.save({ url: 'https://jf.test' }))).toBe('JELLYFIN_API_KEY_MISSING');

    await service.save({ url: 'https://jf.test', apiKey: API_KEY });
    await service.save({ url: 'https://autre.test' });
    expect(await service.getConnection()).toMatchObject({ url: 'https://autre.test', apiKey: API_KEY });
  });

  it('signale une clé illisible si APP_SECRET_KEY a changé', async () => {
    const store = memoryStore();
    await new JellyfinConnectionService(store, KEY, now).save({ url: 'https://jf.test', apiKey: API_KEY });
    const withOtherKey = new JellyfinConnectionService(store, randomBytes(32), now);
    expect(await codeOf(withOtherKey.getConnection())).toBe('JELLYFIN_API_KEY_UNREADABLE');
    expect(await withOtherKey.describe()).toMatchObject({ url: 'https://jf.test', hasApiKey: true });
  });
});
