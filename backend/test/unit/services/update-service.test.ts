import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../../src/lib/logger.js';
import { GithubReleasesError, type GithubRelease, type GithubReleasesClient } from '../../../src/services/updates/github-releases.js';
import { resolveAppHome, type InstallLaunch } from '../../../src/services/updates/install-launcher.js';
import { UPDATES_SETTINGS_KEY, UpdateError, UpdateService, releaseAssetNames, type UpdateServiceDeps } from '../../../src/services/updates/update-service.js';
import { isNewer, parseVersion } from '../../../src/services/updates/versions.js';

const logger = createLogger({ level: 'silent', appEnv: 'test' });
const SECRET = Buffer.alloc(32, 7);
const NOW = new Date('2026-11-29T12:00:00.000Z');
const ARCHIVE = Buffer.from('contenu de l’archive v0.9');

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUBLIC_PEM = publicKey.export({ type: 'spki', format: 'pem' }).toString();

function memoryStore() {
  const values = new Map<string, unknown>();
  return { values, get: async (key: string) => values.get(key), set: async (key: string, value: unknown) => void values.set(key, value) };
}

/** Release v0.9 avec ses trois fichiers ; l'empreinte et la signature peuvent être faussées. */
function release(options: { signWith?: typeof privateKey; checksum?: string } = {}) {
  const names = releaseAssetNames('v0.9');
  const checksum = Buffer.from(`${options.checksum ?? createHash('sha256').update(ARCHIVE).digest('hex')}  ${names.archive}\n`);
  const signature = sign(null, checksum, options.signWith ?? privateKey);
  const files = new Map<number, Buffer>([
    [1, ARCHIVE],
    [2, checksum],
    [3, signature],
  ]);
  const latest: GithubRelease = {
    tag: 'v0.9',
    body: '### Points forts\n- **Mises à jour.**',
    publishedAt: '2026-11-29T10:00:00Z',
    htmlUrl: 'https://github.com/proprietaire/depot/releases/tag/v0.9',
    assets: [
      { id: 1, name: names.archive, size: ARCHIVE.length },
      { id: 2, name: names.checksum, size: checksum.length },
      { id: 3, name: names.signature, size: signature.length },
    ],
  };
  const client: GithubReleasesClient = {
    latest: vi.fn(async () => latest),
    fetchAsset: vi.fn(async (_repo, _token, id: number) => files.get(id)!),
    downloadAsset: vi.fn(async (_repo, _token, id: number, destination: string) => {
      const data = files.get(id)!;
      writeFileSync(destination, data);
      return { bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    }),
  };
  return { latest, client };
}

describe('mises à jour proposées par l’application', () => {
  let appHome: string;
  let launches: InstallLaunch[];

  beforeEach(() => {
    appHome = mkdtempSync(join(tmpdir(), 'jfs-maj-'));
    mkdirSync(join(appHome, 'bin'));
    mkdirSync(join(appHome, 'releases'));
    writeFileSync(join(appHome, 'bin', 'ssh-entry.sh'), '#!/usr/bin/env bash\n');
    launches = [];
  });
  afterEach(() => rmSync(appHome, { recursive: true, force: true }));

  function service(overrides: Partial<UpdateServiceDeps> = {}, store = memoryStore()) {
    const updates = new UpdateService({
      settings: store,
      secretKey: SECRET,
      client: release().client,
      appEnv: 'production',
      dataSource: 'jellyfin',
      appHome,
      currentVersion: '0.8',
      detectedRepository: null,
      publicKeyPem: PUBLIC_PEM,
      launcher: async (launch) => void launches.push(launch),
      logger,
      now: () => NOW,
      ...overrides,
    });
    return { updates, store };
  }

  it('compare les versions, avec ou sans « v » et sans troisième chiffre', () => {
    expect(parseVersion('v0.8.1')).toEqual([0, 8, 1]);
    expect(isNewer('v0.8.1', '0.8')).toBe(true);
    expect(isNewer('v0.10', '0.9.3')).toBe(true);
    expect(isNewer('v0.8', '0.8.0')).toBe(false);
    expect(isNewer('nimporte', '0.8')).toBe(false);
  });

  it('retrouve le dossier d’installation depuis le dossier de lancement du service', () => {
    mkdirSync(join(appHome, 'current', 'backend'), { recursive: true });
    expect(resolveAppHome(null, join(appHome, 'current', 'backend'))).toBe(appHome);
    expect(resolveAppHome(appHome)).toBe(appHome);
    expect(resolveAppHome(null, tmpdir())).toBeNull();
  });

  it('chiffre le jeton, ne le renvoie jamais, et signale une version plus récente', async () => {
    const { updates, store } = service();
    await expect(updates.saveSettings({ repository: 'pas un dépôt', token: 't' })).rejects.toBeInstanceOf(UpdateError);
    await updates.saveSettings({ repository: 'proprietaire/depot', token: 'github_pat_secret' });
    expect(JSON.stringify(store.values.get(UPDATES_SETTINGS_KEY))).not.toContain('github_pat_secret');
    await updates.check();
    const status = await updates.status();
    expect(JSON.stringify(status)).not.toContain('github_pat_secret');
    expect(status).toMatchObject({
      available: true,
      currentVersion: '0.8',
      repository: 'proprietaire/depot',
      hasToken: true,
      lastError: null,
      updateAvailable: true,
      latest: { tag: 'v0.9', version: '0.9', installable: true },
    });
    // Nouveau dépôt sans nouveau jeton : le jeton enregistré est gardé, la vérification oubliée.
    await updates.saveSettings({ repository: 'proprietaire/autre' });
    expect(await updates.status()).toMatchObject({ hasToken: true, latest: null, repository: 'proprietaire/autre' });
  });

  it('prend le dépôt inscrit dans la version installée : un jeton suffit', async () => {
    const client = release().client;
    const { updates } = service({ client, detectedRepository: 'proprietaire/detecte' });
    await updates.saveSettings({ token: 'jeton' });
    await updates.check();
    expect(client.latest).toHaveBeenCalledWith('proprietaire/detecte', 'jeton');
    expect(await updates.status()).toMatchObject({ repository: 'proprietaire/detecte', repositoryDetected: true, hasToken: true, updateAvailable: true });
    // Dépôt saisi avant (version sans cette information) : celui de la version l'emporte.
    await updates.saveSettings({ repository: 'proprietaire/ancien' });
    expect((await updates.status()).repository).toBe('proprietaire/detecte');
    // Sans dépôt détecté, un jeton seul ne suffit pas.
    await expect(service().updates.saveSettings({ token: 'jeton' })).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('n’installe rien hors production, ni sans clé de signature', async () => {
    expect((await service({ appEnv: 'development' }).updates.status()).unavailableReason).toBe('not_production');
    expect((await service({ publicKeyPem: '' }).updates.status()).unavailableReason).toBe('signing_key_missing');
    expect((await service({ appHome: null }).updates.status()).unavailableReason).toBe('install_not_found');
    const { updates } = service({ appEnv: 'development' });
    await expect(updates.startInstall()).rejects.toMatchObject({ code: 'unavailable' });
  });

  describe('installation Docker', () => {
    const docker = (overrides: Partial<UpdateServiceDeps> = {}) =>
      service({ deployMode: 'docker', appHome: null, detectedRepository: 'proprietaire/public', ...overrides });

    it('signale la raison docker, après la démonstration', async () => {
      expect(await docker().updates.status()).toMatchObject({ available: false, unavailableReason: 'docker' });
      expect((await docker({ publicKeyPem: '' }).updates.status()).unavailableReason).toBe('docker');
      expect((await docker({ dataSource: 'demo' }).updates.status()).unavailableReason).toBe('demo');
    });

    it('vérifie les versions du dépôt public sans jeton', async () => {
      const client = release().client;
      const { updates } = docker({ client });
      await updates.check();
      expect(client.latest).toHaveBeenCalledWith('proprietaire/public', null);
      expect(await updates.status()).toMatchObject({ updateAvailable: true, lastError: null });
    });

    it('exige le dépôt inscrit dans l’image', async () => {
      await expect(docker({ detectedRepository: null }).updates.check()).rejects.toMatchObject({ code: 'not_configured' });
    });

    it('refuse l’installation et l’enregistrement d’un jeton', async () => {
      const { updates } = docker();
      await updates.check();
      await expect(updates.startInstall()).rejects.toMatchObject({ code: 'unavailable' });
      await expect(updates.saveSettings({ token: 'jeton' })).rejects.toMatchObject({ code: 'unavailable' });
    });

    it('vérifie les versions périodiquement en production', async () => {
      const client = release().client;
      const { updates } = docker({ client, firstCheckDelayMs: 1 });
      await updates.start();
      await vi.waitFor(() => expect(client.latest).toHaveBeenCalledWith('proprietaire/public', null));
      await updates.stop();
    });
  });

  it('sans Docker, une vérification sans jeton reste refusée', async () => {
    await expect(service({ detectedRepository: 'proprietaire/detecte' }).updates.check()).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('vérifie la signature et l’empreinte, puis lance l’installation habituelle', async () => {
    const { updates, store } = service();
    await updates.saveSettings({ repository: 'proprietaire/depot', token: 'jeton' });
    await updates.check();
    await updates.startInstall();
    await expect(updates.startInstall()).rejects.toMatchObject({ code: 'busy' });
    await updates.settled();
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({ entry: join(appHome, 'bin', 'ssh-entry.sh'), tag: 'v0.9' });
    expect(readFileSync(launches[0]!.archive)).toEqual(ARCHIVE);
    expect(await updates.installState()).toBe('installing');

    // Échec du script (retour à la version précédente) : relu dans le journal.
    writeFileSync(launches[0]!.log, 'Installation de v0.9\nÉCHEC : /api/v1/health ne répond pas\n__FIN__ 20\n');
    const status = await updates.status();
    expect(status.install).toMatchObject({ state: 'failed', version: '0.9', messageKey: 'install.rolledBack', exitCode: 20, message: expect.stringContaining('rolled back') });
    expect(status.install?.logTail).toEqual(['Installation de v0.9', 'ÉCHEC : /api/v1/health ne répond pas']);

    // Réussite : après le redémarrage, la nouvelle version en service termine l'installation.
    store.values.set('updates.state', { ...(store.values.get('updates.state') as object), install: { state: 'installing', tag: 'v0.9', startedAt: NOW.toISOString(), finishedAt: null, message: null, logTail: [], log: launches[0]!.log } });
    const restarted = service({ currentVersion: '0.9' }, store).updates;
    await restarted.start();
    expect((await restarted.status()).install).toMatchObject({ state: 'succeeded', version: '0.9' });
    expect((await restarted.status()).updateAvailable).toBe(false);
    await restarted.stop();
  });

  it('refuse une archive signée par une autre clé, ou qui ne correspond pas à son empreinte', async () => {
    const other = generateKeyPairSync('ed25519').privateKey;
    for (const [client, message] of [
      [release({ signWith: other }).client, 'install.badSignature'],
      [release({ checksum: 'a'.repeat(64) }).client, 'install.checksumMismatch'],
    ] as const) {
      launches = [];
      const { updates } = service({ client });
      await updates.saveSettings({ repository: 'proprietaire/depot', token: 'jeton' });
      await updates.check();
      await updates.startInstall();
      await updates.settled();
      expect(launches).toHaveLength(0);
      expect((await updates.status()).install).toMatchObject({ state: 'failed', messageKey: message, message: expect.stringContaining('Nothing was installed.') });
    }
  });

  it('garde la clé d’une erreur connue survenue pendant l’installation', async () => {
    const failing: GithubReleasesClient = {
      ...release().client,
      downloadAsset: vi.fn(async () => Promise.reject(new GithubReleasesError('unauthorized', 'github.unauthorized'))),
    };
    const { updates } = service({ client: failing });
    await updates.saveSettings({ repository: 'proprietaire/depot', token: 'jeton' });
    await updates.check();
    await updates.startInstall();
    await updates.settled();
    expect(launches).toHaveLength(0);
    expect((await updates.status()).install).toMatchObject({ state: 'failed', messageKey: 'github.unauthorized' });
  });

  it('ne propose rien quand la version en service est la dernière', async () => {
    const { updates } = service({ currentVersion: '0.9' });
    await updates.saveSettings({ repository: 'proprietaire/depot', token: 'jeton' });
    await updates.check();
    expect((await updates.status()).updateAvailable).toBe(false);
    await expect(updates.startInstall()).rejects.toMatchObject({ code: 'no_update' });
  });

  it('garde l’erreur de vérification sans la lever', async () => {
    const client: GithubReleasesClient = { ...release().client, latest: vi.fn(async () => Promise.reject(new Error('GitHub refuse le jeton'))) };
    const { updates } = service({ client });
    await updates.saveSettings({ repository: 'proprietaire/depot', token: 'jeton' });
    await updates.check();
    expect(await updates.status()).toMatchObject({ lastError: 'GitHub refuse le jeton', lastCheckAt: NOW.toISOString(), latest: null });
  });
});
