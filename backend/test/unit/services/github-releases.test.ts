import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { HttpGithubReleasesClient } from '../../../src/services/updates/github-releases.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('client des Releases GitHub', () => {
  it('lit la dernière Release et ses fichiers joints', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      json({ tag_name: 'v0.9', body: 'Notes', published_at: '2026-11-29T10:00:00Z', html_url: 'https://github.com/r', assets: [{ id: 1, name: 'release-v0.9.tar.gz', size: 10 }, { bad: true }] }),
    );
    const client = new HttpGithubReleasesClient(fetchImpl as typeof fetch);
    expect(await client.latest('proprietaire/depot', 'jeton')).toEqual({
      tag: 'v0.9',
      body: 'Notes',
      publishedAt: '2026-11-29T10:00:00Z',
      htmlUrl: 'https://github.com/r',
      assets: [{ id: 1, name: 'release-v0.9.tar.gz', size: 10 }],
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.github.com/repos/proprietaire/depot/releases/latest');
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer jeton');
  });

  it('lit un dépôt public sans jeton : aucun en-tête Authorization', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      json({ tag_name: 'v1.0', body: '', published_at: null, html_url: 'https://github.com/r', assets: [] }),
    );
    await new HttpGithubReleasesClient(fetchImpl as typeof fetch).latest('proprietaire/public', null);
    const headers = fetchImpl.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();
    expect(headers['User-Agent']).toBeTruthy();
  });

  it('distingue « aucune Release » d’un dépôt inaccessible, et traduit les refus', async () => {
    const noRelease = vi.fn(async (url: string | URL | Request) => (String(url).endsWith('/releases/latest') ? json({}, 404) : json({ id: 1 })));
    expect(await new HttpGithubReleasesClient(noRelease as typeof fetch).latest('p/d', 'j')).toBeNull();
    const noAccess = vi.fn(async () => json({}, 404));
    await expect(new HttpGithubReleasesClient(noAccess as typeof fetch).latest('p/d', 'j')).rejects.toMatchObject({ code: 'not_found' });
    const badToken = vi.fn(async () => json({}, 401));
    await expect(new HttpGithubReleasesClient(badToken as typeof fetch).latest('p/d', 'j')).rejects.toMatchObject({ code: 'unauthorized' });
    const offline = vi.fn(async () => Promise.reject(new TypeError('fetch failed')));
    await expect(new HttpGithubReleasesClient(offline as typeof fetch).latest('p/d', 'j')).rejects.toMatchObject({ code: 'network' });
  });

  it('suit la redirection vers le stockage sans le jeton, et calcule l’empreinte en téléchargeant', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jfs-gh-'));
    try {
      const calls: { url: string; headers: Record<string, string> }[] = [];
      const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
        return String(url).startsWith('https://api.github.com')
          ? new Response(null, { status: 302, headers: { location: 'https://stockage.example/archive' } })
          : new Response('abc', { status: 200 });
      });
      const client = new HttpGithubReleasesClient(fetchImpl as typeof fetch);
      const result = await client.downloadAsset('p/d', 'jeton', 7, join(dir, 'a.tar.gz'), 1_000);
      expect(result).toEqual({ bytes: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' });
      expect(readFileSync(join(dir, 'a.tar.gz'), 'utf8')).toBe('abc');
      expect(calls[0]?.headers['Authorization']).toBe('Bearer jeton');
      expect(calls[1]).toMatchObject({ url: 'https://stockage.example/archive' });
      expect(calls[1]?.headers['Authorization']).toBeUndefined();
      await expect(client.downloadAsset('p/d', 'jeton', 7, join(dir, 'b.tar.gz'), 2)).rejects.toMatchObject({ code: 'too_large' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
