import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type AppConfig } from '../../../src/config/env.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** Conteneur MariaDB de développement (nom fixé par `name:` dans docker/dev/compose.yml). */
const DOCKER_CONTAINER = 'jellyfin-stat-dev-mariadb-1';

/** Clé stable pour toute la série de tests (même valeur dans tous les fichiers). */
const TEST_SECRET_KEY = randomBytes(32).toString('base64');

/**
 * Configuration des tests d'intégration, sans fichier à créer :
 * - `backend/.env.test` s'il existe (facultatif) ;
 * - sinon les identifiants de la base Docker locale, lus dans `docker/dev/.env`.
 * L'environnement est toujours `test` : la configuration refuse toute base qui ne finit pas par _test.
 */
export function loadTestConfig(overrides: Record<string, string> = {}): AppConfig {
  for (const file of [path.join(backendDir, '.env.test'), path.join(backendDir, '../docker/dev/.env')]) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
  const env = process.env;
  return loadConfig({
    APP_ENV: 'test',
    DB_HOST: env['TEST_DB_HOST'] ?? '127.0.0.1',
    DB_PORT: env['TEST_DB_PORT'] ?? env['DEV_DB_PORT'] ?? '3307',
    DB_NAME: env['TEST_DB_NAME'] ?? 'jellyfin_stat_test',
    DB_USER: env['TEST_DB_USER'] ?? 'jellyfin_stat',
    DB_PASSWORD: env['TEST_DB_PASSWORD'] ?? env['DEV_DB_PASSWORD'],
    APP_SECRET_KEY: env['TEST_APP_SECRET_KEY'] ?? TEST_SECRET_KEY,
    LOG_LEVEL: 'silent',
    // Outils MariaDB des sauvegardes : par défaut ceux du conteneur Docker de développement.
    BACKUP_DUMP_COMMAND: env['TEST_BACKUP_DUMP_COMMAND'] ?? `docker exec -i -e MYSQL_PWD ${DOCKER_CONTAINER} mariadb-dump`,
    BACKUP_CLIENT_COMMAND: env['TEST_BACKUP_CLIENT_COMMAND'] ?? `docker exec -i -e MYSQL_PWD ${DOCKER_CONTAINER} mariadb`,
    BACKUP_DB_HOST: env['TEST_BACKUP_DB_HOST'] ?? '127.0.0.1',
    BACKUP_DB_PORT: env['TEST_BACKUP_DB_PORT'] ?? '3306',
    ...overrides,
  });
}
