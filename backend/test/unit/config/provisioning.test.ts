import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../../src/config/env.js';
import { testDatabaseOf } from '../../../src/db/provisioning.js';

const env = (overrides: Record<string, string> = {}) => ({
  APP_ENV: 'development',
  DB_NAME: 'jellyfin_stat_dev',
  DB_USER: 'jellyfin_stat',
  DB_PASSWORD: 'mot-de-passe-tres-secret',
  APP_SECRET_KEY: randomBytes(32).toString('base64'),
  ...overrides,
});

describe('création de la base (db:create)', () => {
  it('limite par défaut l’utilisateur au serveur lui-même', () => {
    expect(loadConfig(env()).provisioning.userHosts).toEqual(['localhost', '127.0.0.1']);
    expect(loadConfig(env({ DB_USER_HOSTS: ' % ' })).provisioning.userHosts).toEqual(['%']);
    expect(loadConfig(env({ DB_USER_HOSTS: 'localhost, 127.0.0.1,::1' })).provisioning.userHosts).toEqual(['localhost', '127.0.0.1', '::1']);
    expect(() => loadConfig(env({ DB_USER_HOSTS: "localhost'; DROP" }))).toThrow(ConfigError);
  });

  it('prend le mot de passe root de Docker en développement, jamais en production', () => {
    expect(loadConfig(env({ DEV_DB_ROOT_PASSWORD: 'racine' })).provisioning).toMatchObject({ adminUser: 'root', adminPassword: 'racine' });
    const production = loadConfig(env({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat', DEV_DB_ROOT_PASSWORD: 'racine' }));
    expect(production.provisioning.adminPassword).toBeNull();
    expect(loadConfig(env({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat', DB_ADMIN_PASSWORD: 'admin' })).provisioning.adminPassword).toBe('admin');
  });

  it('crée la base de test seulement en développement', () => {
    expect(testDatabaseOf(loadConfig(env()))).toBe('jellyfin_stat_test');
    expect(testDatabaseOf(loadConfig(env({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat' })))).toBeNull();
  });
});
