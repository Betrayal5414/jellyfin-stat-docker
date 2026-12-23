import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Writable } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../../src/config/env.js';
import { nextBackupTime } from '../../../src/services/backups/backup-settings.js';
import { BACKUP_FILE_PATTERN, BACKUP_ID_PATTERN, backupDate, writeSqlBackup } from '../../../src/services/backups/backup-service.js';
import { backupBeforeMigrations } from '../../../src/services/backups/before-migration.js';
import { dumpArgs, restoreArgs } from '../../../src/services/backups/mariadb-tools.js';

const PARIS = 'Europe/Paris';
const env = (overrides: Record<string, string> = {}) => ({
  APP_ENV: 'development',
  DB_NAME: 'jellyfin_stat_dev',
  DB_USER: 'jellyfin_stat',
  DB_PASSWORD: 'mot-de-passe-tres-secret',
  APP_SECRET_KEY: randomBytes(32).toString('base64'),
  ...overrides,
});

describe('prochaine sauvegarde', () => {
  // Mardi 24/11/2026, 12 h UTC (13 h à Paris).
  const after = new Date('2026-11-24T12:00:00Z');

  it('chaque nuit : le lendemain à l’heure choisie, ou le jour même si elle n’est pas passée', () => {
    expect(nextBackupTime(after, 3, 'daily', PARIS).toISOString()).toBe('2026-11-25T02:00:00.000Z');
    expect(nextBackupTime(after, 22, 'daily', PARIS).toISOString()).toBe('2026-11-24T21:00:00.000Z');
  });

  it('chaque semaine : le lundi suivant', () => {
    expect(nextBackupTime(after, 3, 'weekly', PARIS).toISOString()).toBe('2026-11-30T02:00:00.000Z');
    // Un lundi avant l'heure : le jour même.
    expect(nextBackupTime(new Date('2026-11-30T01:00:00Z'), 3, 'weekly', PARIS).toISOString()).toBe('2026-11-30T02:00:00.000Z');
    // Un lundi après l'heure : le lundi suivant.
    expect(nextBackupTime(new Date('2026-11-30T02:00:00Z'), 3, 'weekly', PARIS).toISOString()).toBe('2026-12-07T02:00:00.000Z');
  });

  it('chaque mois : le 1er du mois suivant (ou du mois en cours avant l’heure)', () => {
    expect(nextBackupTime(after, 3, 'monthly', PARIS).toISOString()).toBe('2026-12-01T02:00:00.000Z');
    expect(nextBackupTime(new Date('2026-12-01T01:00:00Z'), 3, 'monthly', PARIS).toISOString()).toBe('2026-12-01T02:00:00.000Z');
    expect(nextBackupTime(new Date('2026-12-15T00:00:00Z'), 3, 'monthly', PARIS).toISOString()).toBe('2027-01-01T02:00:00.000Z');
  });

  it('suit l’heure d’été', () => {
    // Le 29/03/2026, Paris passe à UTC+2 : 3 h locales = 1 h UTC.
    expect(nextBackupTime(new Date('2026-03-28T12:00:00Z'), 3, 'daily', PARIS).toISOString()).toBe('2026-03-29T01:00:00.000Z');
  });
});

describe('outils MariaDB', () => {
  it('par défaut : mariadb-dump et mariadb, sur la base de DB_HOST et DB_PORT', () => {
    const config = loadConfig(env({ DB_PORT: '3307' }));
    expect(config.backupTools).toEqual({ dump: ['mariadb-dump'], client: ['mariadb'], host: '127.0.0.1', port: 3307 });
  });

  it('accepte une commande en plusieurs mots (conteneur Docker) et une adresse propre aux outils', () => {
    const config = loadConfig(env({
      BACKUP_DUMP_COMMAND: 'docker exec -i -e MYSQL_PWD jellyfin-stat-dev-mariadb-1 mariadb-dump',
      BACKUP_DB_PORT: '3306',
    }));
    expect(config.backupTools.dump).toEqual(['docker', 'exec', '-i', '-e', 'MYSQL_PWD', 'jellyfin-stat-dev-mariadb-1', 'mariadb-dump']);
    expect(config.backupTools.port).toBe(3306);
  });

  it('refuse une commande qui demanderait un shell', () => {
    for (const value of ['mariadb-dump; rm -rf /', 'mariadb-dump | gzip', '"mariadb-dump"', 'mariadb-dump $HOME']) {
      expect(() => loadConfig(env({ BACKUP_DUMP_COMMAND: value }))).toThrow(ConfigError);
    }
  });

  it('ne met jamais le mot de passe sur la ligne de commande', () => {
    const config = loadConfig(env({ BACKUP_DUMP_COMMAND: 'docker exec -i -e MYSQL_PWD conteneur mariadb-dump' }));
    const target = { tools: config.backupTools, db: config.db };
    const args = [...dumpArgs(target), ...restoreArgs(target)];
    expect(args.join(' ')).not.toContain('mot-de-passe-tres-secret');
    expect(args.some((arg) => arg.startsWith('--password') || arg === '-p')).toBe(false);
    expect(dumpArgs(target)).toEqual([
      'exec', '-i', '-e', 'MYSQL_PWD', 'conteneur', 'mariadb-dump',
      '--host=127.0.0.1', '--port=3306', '--user=jellyfin_stat', '--default-character-set=utf8mb4',
      '--single-transaction', '--quick', '--hex-blob', 'jellyfin_stat_dev',
    ]);
  });
});

describe('noms des fichiers de sauvegarde', () => {
  it('ne reconnaît que les fichiers produits par l’application', () => {
    expect(BACKUP_FILE_PATTERN.test('jellyfin-stat-jellyfin_stat_dev-20261124-031500.sql.gz')).toBe(true);
    expect(BACKUP_FILE_PATTERN.test('jellyfin-stat-jellyfin_stat_dev-20261124-031500.jsonl.gz')).toBe(true);
    expect(BACKUP_FILE_PATTERN.test('jellyfin-stat-jellyfin_stat_dev-20261124-031500-avant-restauration.sql.gz')).toBe(true);
    expect(BACKUP_FILE_PATTERN.test('jellyfin-stat-jellyfin_stat-20261124-031500-avant-migration.sql.gz')).toBe(true);
    for (const name of [
      '../etc/passwd',
      'jellyfin-stat-x-20261124-031500.sql.gz.part',
      'autre.sql.gz',
      'jellyfin-stat-x-2026-031500.sql.gz',
      'jellyfin-stat-x-20261124-031500-autre.sql.gz',
    ]) {
      expect(BACKUP_FILE_PATTERN.test(name)).toBe(false);
    }
  });

  it('tire la date (UTC) et la nature de la sauvegarde de son nom commun', () => {
    expect(backupDate('jellyfin-stat-jellyfin_stat-20261128-031500')?.toISOString()).toBe('2026-11-28T03:15:00.000Z');
    expect(backupDate('jellyfin-stat-jellyfin_stat-20261128-031500-avant-restauration')?.toISOString()).toBe('2026-11-28T03:15:00.000Z');
    expect(backupDate('jellyfin-stat-jellyfin_stat-20261128-031500.sql.gz')).toBeNull();
    expect(backupDate('../jellyfin-stat-x-20261128-031500')).toBeNull();
    expect(BACKUP_ID_PATTERN.test('jellyfin-stat-x-20261128-031500/../y')).toBe(false);
  });
});

describe('sauvegarde avant migration', () => {
  const NOW = new Date('2026-12-22T14:05:09.000Z');
  const target = { tools: { dump: ['mariadb-dump'], client: ['mariadb'], host: 'mariadb', port: 3306 }, db: { name: 'jellyfin_stat', user: 'jellyfin_stat', password: 'x' } };
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'jfs-avant-migration-'));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it('écrit la sauvegarde SQL compressée sous un nom « avant-migration »', async () => {
    const dump = async (_target: unknown, out: Writable) => void out.write('-- sauvegarde\n');
    const name = await writeSqlBackup(target, directory, NOW, dump);
    expect(name).toBe('jellyfin-stat-jellyfin_stat-20261222-140509-avant-migration.sql.gz');
    expect(readdirSync(directory)).toEqual([name]);
    expect(gunzipSync(readFileSync(join(directory, name))).toString()).toBe('-- sauvegarde\n');
  });

  it('remonte l’échec de l’outil sans laisser de fichier', async () => {
    const dump = async () => Promise.reject(new Error('mariadb-dump introuvable'));
    await expect(writeSqlBackup(target, directory, NOW, dump)).rejects.toThrow('mariadb-dump introuvable');
    expect(readdirSync(directory)).toEqual([]);
  });

  it('ne sauvegarde pas une base neuve, ni une base à jour', async () => {
    let calls = 0;
    const write = async () => {
      calls += 1;
      return 'fichier';
    };
    expect(await backupBeforeMigrations([], 16, write)).toBeNull();
    expect(await backupBeforeMigrations(Array.from({ length: 16 }, (_, n) => `m${n}`), 16, write)).toBeNull();
    expect(calls).toBe(0);
  });

  it('sauvegarde quand une migration attend sur une base déjà remplie', async () => {
    expect(await backupBeforeMigrations(['0017-nouvelle'], 17, async () => 'fichier.sql.gz')).toBe('fichier.sql.gz');
  });

  it('laisse remonter un échec de la sauvegarde (la migration ne doit pas suivre)', async () => {
    await expect(backupBeforeMigrations(['0017-nouvelle'], 17, async () => Promise.reject(new Error('disque plein')))).rejects.toThrow('disque plein');
  });
});
