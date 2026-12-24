import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, invocationDirectory, loadConfig } from '../../../src/config/env.js';

const SECRET = randomBytes(32).toString('base64');
const DB_PASSWORD = 'mot-de-passe-tres-secret';

function devEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    APP_ENV: 'development',
    DB_NAME: 'jellyfin_stat_dev',
    DB_USER: 'jellyfin_stat',
    DB_PASSWORD,
    APP_SECRET_KEY: SECRET,
    ...overrides,
  };
}

function problemsOf(env: Record<string, string | undefined>): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  throw new Error('loadConfig aurait dû échouer');
}

describe('loadConfig', () => {
  it('applique les valeurs par défaut', () => {
    const config = loadConfig(devEnv());
    expect(config.server).toEqual({ host: '127.0.0.1', port: 38_864, basePath: '', trustProxy: 'loopback' });
    expect(config.db.port).toBe(3306);
    expect(config.security.sessionTtlHours).toBe(168);
    expect(config.security.secretKey).toHaveLength(32);
    expect(config.dataSource).toBe('jellyfin');
    expect(config.log.level).toBe('info');
    expect(config.obsoleteVariables).toEqual([]);
  });

  it('traite les variables vides comme absentes', () => {
    const config = loadConfig(devEnv({ PORT: '', BASE_PATH: '', LOCAL_ADMIN_USER: '', JELLYFIN_URL: '' }));
    expect(config.server.port).toBe(38_864);
    expect(config.server.basePath).toBe('');
    expect(config.obsoleteVariables).toEqual([]);
  });

  it('accepte un BASE_PATH valide et refuse un BASE_PATH mal formé', () => {
    expect(loadConfig(devEnv({ BASE_PATH: '/jellyfin-stat' })).server.basePath).toBe('/jellyfin-stat');
    expect(problemsOf(devEnv({ BASE_PATH: '/jellyfin-stat/' }))[0]).toMatch(/^BASE_PATH/);
    expect(problemsOf(devEnv({ BASE_PATH: 'jellyfin-stat' }))[0]).toMatch(/^BASE_PATH/);
  });

  it('signale les variables obligatoires manquantes', () => {
    const problems = problemsOf({ APP_ENV: 'development' });
    for (const name of ['DB_NAME', 'DB_USER', 'DB_PASSWORD', 'APP_SECRET_KEY']) {
      expect(problems.some((p) => p.startsWith(name))).toBe(true);
    }
  });

  it('écrit chaque problème en anglais : « VARIABLE: message »', () => {
    const problems = problemsOf({ APP_ENV: 'development' });
    expect(problems.find((p) => p.startsWith('DB_NAME'))).toMatch(/^DB_NAME: /);
  });

  it('refuse une clé secrète qui ne fait pas 32 octets', () => {
    const problems = problemsOf(devEnv({ APP_SECRET_KEY: randomBytes(16).toString('base64') }));
    expect(problems.some((p) => p.startsWith('APP_SECRET_KEY'))).toBe(true);
  });

  it("n'inclut jamais les valeurs des secrets dans les messages d'erreur", () => {
    const problems = problemsOf(devEnv({ APP_SECRET_KEY: 'cle-invalide', DB_NAME: 'prod' }));
    const text = problems.join('\n');
    expect(text).not.toContain(DB_PASSWORD);
    expect(text).not.toContain('cle-invalide');
  });

  describe('garde-fous sur la base de données', () => {
    it('exige une base _dev en développement et en démo', () => {
      expect(problemsOf(devEnv({ DB_NAME: 'jellyfin_stat' }))[0]).toMatch(/_dev/);
      expect(() => loadConfig(devEnv({ APP_ENV: 'demo', DATA_SOURCE: 'demo' }))).not.toThrow();
    });

    it('exige une base _test en environnement test', () => {
      expect(problemsOf(devEnv({ APP_ENV: 'test' }))[0]).toMatch(/_test/);
      expect(() => loadConfig(devEnv({ APP_ENV: 'test', DB_NAME: 'jellyfin_stat_test' }))).not.toThrow();
    });

    it('interdit une base _dev ou _test en production', () => {
      expect(problemsOf(devEnv({ APP_ENV: 'production' }))[0]).toMatch(/production/);
      expect(problemsOf(devEnv({ APP_ENV: 'production', DB_NAME: 'x_test' }))[0]).toMatch(/production/);
    });

    it('accepte une configuration de production conforme', () => {
      const config = loadConfig(
        devEnv({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat', BASE_PATH: '/jellyfin-stat' }),
      );
      expect(config.appEnv).toBe('production');
    });
  });

  it("interdit en production l'écoute sur une interface publique", () => {
    const problems = problemsOf(devEnv({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat', HOST: '0.0.0.0' }));
    expect(problems.some((p) => p.startsWith('HOST'))).toBe(true);
  });

  describe('mode de déploiement (DEPLOY_MODE)', () => {
    const prod = (overrides: Record<string, string | undefined> = {}) =>
      devEnv({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat', ...overrides });

    it('vaut server par défaut', () => {
      expect(loadConfig(devEnv()).deployMode).toBe('server');
    });

    it("autorise en Docker l'écoute sur toutes les interfaces en production", () => {
      const config = loadConfig(prod({ DEPLOY_MODE: 'docker', HOST: '0.0.0.0' }));
      expect(config.deployMode).toBe('docker');
      expect(config.server.host).toBe('0.0.0.0');
    });

    it("garde l'écoute locale obligatoire en mode server", () => {
      expect(problemsOf(prod({ DEPLOY_MODE: 'server', HOST: '0.0.0.0' })).some((p) => p.startsWith('HOST'))).toBe(true);
    });

    it('garde les autres règles de production en Docker', () => {
      const problems = problemsOf(prod({ DEPLOY_MODE: 'docker', HOST: '0.0.0.0', DB_NAME: 'jellyfin_stat_dev' }));
      expect(problems.some((p) => p.startsWith('DB_NAME'))).toBe(true);
      expect(problems.some((p) => p.startsWith('HOST'))).toBe(false);
    });

    it('refuse un mode inconnu', () => {
      expect(problemsOf(devEnv({ DEPLOY_MODE: 'kubernetes' })).some((p) => p.startsWith('DEPLOY_MODE'))).toBe(true);
    });
  });

  describe('proxy inverse de confiance (TRUST_PROXY)', () => {
    it('ne fait confiance par défaut qu’à la boucle locale', () => {
      expect(loadConfig(devEnv()).server.trustProxy).toBe('loopback');
    });

    it('accepte une adresse, un sous-réseau ou une liste', () => {
      expect(loadConfig(devEnv({ TRUST_PROXY: '172.16.0.0/12' })).server.trustProxy).toBe('172.16.0.0/12');
      expect(loadConfig(devEnv({ TRUST_PROXY: 'loopback, 10.0.0.5' })).server.trustProxy).toBe('loopback, 10.0.0.5');
    });

    it('fait confiance d’office aux réseaux privés en Docker (proxy dans un conteneur ou sur la machine)', () => {
      const docker = (overrides: Record<string, string | undefined> = {}) => devEnv({ DEPLOY_MODE: 'docker', ...overrides });
      expect(loadConfig(docker()).server.trustProxy).toBe('loopback, uniquelocal');
      expect(loadConfig(docker({ TRUST_PROXY: '10.0.0.5' })).server.trustProxy).toBe('10.0.0.5');
    });

    it('lit un nombre de proxys comme un nombre', () => {
      expect(loadConfig(devEnv({ TRUST_PROXY: '1' })).server.trustProxy).toBe(1);
    });

    it('refuse de faire confiance à toutes les adresses', () => {
      for (const value of ['true', '*']) {
        expect(problemsOf(devEnv({ TRUST_PROXY: value })).some((p) => p.startsWith('TRUST_PROXY')), value).toBe(true);
      }
    });
  });

  it('impose la source demo en environnement demo et jellyfin en production', () => {
    expect(problemsOf(devEnv({ APP_ENV: 'demo' })).some((p) => p.startsWith('DATA_SOURCE'))).toBe(true);
    const prod = devEnv({ APP_ENV: 'production', DB_NAME: 'jellyfin_stat', DATA_SOURCE: 'demo' });
    expect(problemsOf(prod).some((p) => p.startsWith('DATA_SOURCE'))).toBe(true);
  });

  it('signale les variables retirées encore présentes (compte de secours, amorçage Jellyfin), sans les valeurs', () => {
    const config = loadConfig(
      devEnv({ LOCAL_ADMIN_USER: 'secours', LOCAL_ADMIN_PASSWORD_HASH: 'scrypt$abc', JELLYFIN_URL: 'pas une url', JELLYFIN_API_KEY: 'k' }),
    );
    expect(config.obsoleteVariables).toEqual(['LOCAL_ADMIN_USER', 'LOCAL_ADMIN_PASSWORD_HASH', 'JELLYFIN_URL', 'JELLYFIN_API_KEY']);
    expect(JSON.stringify(config)).not.toContain('scrypt$abc');
  });
});

describe('dossier de lancement des commandes', () => {
  it("utilise le dossier d'origine fourni par npm (npm --prefix backend), sinon le dossier courant", () => {
    expect(invocationDirectory({ INIT_CWD: '/projet' })).toBe('/projet');
    expect(invocationDirectory({})).toBe(process.cwd());
  });
});
