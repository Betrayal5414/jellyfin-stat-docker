import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { JellyfinApiError, JellyfinHttpClient } from '../../../src/integrations/jellyfin/http-client.js';
import { fakeFetch, json } from './fake-fetch.js';

const identity = { client: 'Jellyfin Stat', device: 'backend', deviceId: 'jellyfin-stat-backend', version: '0.1.0' };
const connection = { url: 'http://127.0.0.1:8096/jellyfin/', apiKey: 'cle-api-de-test-0123456789' };
const schema = z.object({ Version: z.string() });

function client(replies: Parameters<typeof fakeFetch>[0], retries = 2) {
  const fetch = fakeFetch(replies);
  const sleeps: number[] = [];
  const http = new JellyfinHttpClient(connection, identity, {
    fetchImpl: fetch.impl,
    retries,
    retryDelayMs: 100,
    sleep: async (ms) => void sleeps.push(ms),
  });
  return { http, calls: fetch.calls, sleeps };
}

async function errorOf(promise: Promise<unknown>): Promise<JellyfinApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof JellyfinApiError) return error;
    throw error;
  }
  throw new Error('Une erreur était attendue');
}

describe('JellyfinHttpClient', () => {
  it("envoie la clé API dans l'en-tête Authorization, jamais dans l'URL", async () => {
    const { http, calls } = client([json({ Version: '12.4.0' })]);
    await http.get('System/Info', { fields: ['A', 'B'], startIndex: 0, absent: undefined }, schema);

    const call = calls[0];
    expect(call?.url.pathname).toBe('/jellyfin/System/Info');
    expect(call?.url.search).toBe('?fields=A%2CB&startIndex=0');
    expect(call?.url.href).not.toContain(connection.apiKey);
    expect(call?.headers['authorization']).toBe(
      'MediaBrowser Client="Jellyfin%20Stat", Device="backend", DeviceId="jellyfin-stat-backend", Version="0.1.0", Token="cle-api-de-test-0123456789"',
    );
  });

  it('réessaie les erreurs passagères (5xx, réseau) avec un délai croissant', async () => {
    const { http, calls, sleeps } = client([json({}, 503), new TypeError('fetch failed'), json({ Version: '12.4.0' })]);
    await expect(http.get('System/Info', {}, schema)).resolves.toEqual({ Version: '12.4.0' });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([100, 300]);
  });

  it('abandonne après le nombre maximal de tentatives', async () => {
    const { http, calls } = client([json({}, 502)], 2);
    const error = await errorOf(http.get('System/Info', {}, schema));
    expect(error.kind).toBe('unavailable');
    expect(calls).toHaveLength(3);
  });

  it('ne réessaie pas une clé refusée (401/403)', async () => {
    const { http, calls } = client([json({}, 401)]);
    const error = await errorOf(http.get('System/Info', {}, schema));
    expect(error.kind).toBe('unauthorized');
    expect(calls).toHaveLength(1);
  });

  it('distingue une ressource absente et une réponse au format inattendu', async () => {
    expect((await errorOf(client([json({}, 404)]).http.get('X', {}, schema))).kind).toBe('not_found');
    expect((await errorOf(client([json({ autre: true })]).http.get('X', {}, schema))).kind).toBe('unexpected_response');
    expect((await errorOf(client([new Response('<html>', { status: 200 })]).http.get('X', {}, schema))).kind).toBe(
      'unexpected_response',
    );
  });

  it('donne à chaque erreur une clé traduite par l’interface et un message anglais', async () => {
    const unavailable = await errorOf(client([json({}, 502)], 0).http.get('System/Info', {}, schema));
    expect(unavailable).toMatchObject({ key: 'jellyfin.httpError', params: { status: 502 }, message: 'Jellyfin is unavailable (HTTP 502).' });
    const unreachable = await errorOf(client([new TypeError('fetch failed')], 0).http.get('X', {}, schema));
    expect(unreachable).toMatchObject({ key: 'jellyfin.unreachable', message: 'Jellyfin is unreachable.' });
    expect(await errorOf(client([json({}, 401)]).http.get('X', {}, schema))).toMatchObject({ key: 'jellyfin.apiKeyRejected' });
    expect(await errorOf(client([json({}, 404)]).http.get('X', {}, schema))).toMatchObject({ key: 'jellyfin.notFound', params: { path: 'X' } });
    expect(await errorOf(client([json({}, 418)]).http.get('X', {}, schema))).toMatchObject({ key: 'jellyfin.unexpectedStatus', params: { status: 418 } });
    expect(await errorOf(client([new Response('<html>', { status: 200 })]).http.get('X', {}, schema))).toMatchObject({ key: 'jellyfin.unreadableResponse' });
    expect(await errorOf(client([json({ autre: true })]).http.get('X', {}, schema))).toMatchObject({ key: 'jellyfin.unexpectedFormat' });
  });

  it('traite un délai dépassé comme une indisponibilité', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const error = await errorOf(client([timeout], 0).http.get('X', {}, schema));
    expect(error.kind).toBe('unavailable');
  });
});
