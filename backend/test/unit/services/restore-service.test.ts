import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../../src/lib/logger.js';
import type { BackupEntry, BackupService } from '../../../src/services/backups/backup-service.js';
import { RestoreRefusedError, RestoreService, type RestoreServiceDependencies } from '../../../src/services/backups/restore-service.js';

/**
 * Restauration depuis l'interface, avec des substituts (le parcours réel, sur MariaDB, est vérifié
 * par les tests d'intégration) : ordre des étapes, reprise des activités, échecs rares.
 */

const ID = 'jellyfin-stat-jellyfin_stat-20261128-030000';
const SAFETY = 'jellyfin-stat-jellyfin_stat-20261128-150000-avant-restauration';
const ENTRY: BackupEntry = {
  id: ID,
  createdAt: new Date('2026-11-28T03:00:00Z'),
  beforeRestore: false,
  imported: false,
  beforeMigration: false,
  sql: { fileName: `${ID}.sql.gz`, sizeBytes: 10 },
  jsonl: { fileName: `${ID}.jsonl.gz`, sizeBytes: 10 },
};

function setup(overrides: Partial<RestoreServiceDependencies> = {}, backupOverrides: Partial<Record<keyof BackupService, unknown>> = {}) {
  const calls: string[] = [];
  const backups = {
    databaseName: 'jellyfin_stat',
    find: vi.fn(async (id: string) => (id === ID ? ENTRY : null)),
    fileOf: vi.fn(async (id: string) => ({ path: `/sauvegardes/${id}.sql.gz`, fileName: `${id}.sql.gz`, sizeBytes: 10 })),
    migrationsOf: vi.fn(async () => ['0001-settings-and-auth']),
    run: vi.fn(async () => {
      calls.push('sécurité');
      return { id: SAFETY, files: [], removed: [] };
    }),
    openSql: vi.fn((file: string) => Readable.from([file])),
    forgetRunning: vi.fn(async () => {
      calls.push('lignes en cours');
    }),
    ...backupOverrides,
  } as unknown as BackupService;
  const restoreSql = vi.fn(async (_target: unknown, input: Readable) => {
    for await (const chunk of input) calls.push(`charge ${String(chunk)}`);
  });
  const deps: RestoreServiceDependencies = {
    backups,
    target: { tools: { dump: ['d'], client: ['c'], host: 'h', port: 1 }, db: { name: 'jellyfin_stat', user: 'u', password: 'p' } },
    knownMigrations: ['0001-settings-and-auth'],
    migrate: vi.fn(async () => {
      calls.push('migrations');
    }),
    revokeSessions: vi.fn(async () => {
      calls.push('sessions');
    }),
    rebuildStats: vi.fn(async () => {
      calls.push('statistiques');
    }),
    pause: vi.fn(async () => {
      calls.push('pause');
      return async () => {
        calls.push('reprise');
      };
    }),
    busyReason: vi.fn(async () => null),
    logger: createLogger({ level: 'silent', appEnv: 'test' }),
    now: () => new Date('2026-11-28T15:00:00Z'),
    restoreSql,
    ...overrides,
  };
  return { service: new RestoreService(deps), calls, restoreSql };
}

describe('restauration depuis l’interface', () => {
  it('suspend les activités, sauvegarde, restaure, puis reprend', async () => {
    const { service, calls } = setup();
    await service.start(ID, 'jellyfin_stat');
    expect(service.active).toBe(true);
    await service.whenIdle();
    expect(service.active).toBe(false);
    expect(calls).toEqual([
      'pause',
      'sécurité',
      `charge /sauvegardes/${ID}.sql.gz`,
      'migrations',
      'lignes en cours',
      'sessions',
      'statistiques',
      'reprise',
    ]);
    expect(service.status()).toMatchObject({ state: 'succeeded', step: null, rolledBack: false, error: null, safetyBackupId: SAFETY });
  });

  it('refuse sans rien modifier : confirmation, sauvegarde absente, opération en cours, fichier étranger', async () => {
    const refusal = async (promise: Promise<void>) => {
      const error = await promise.catch((caught: unknown) => caught);
      return error instanceof RestoreRefusedError ? error.code : error;
    };
    expect(await refusal(setup().service.start(ID, 'JELLYFIN_STAT'))).toBe('confirmation');
    expect(await refusal(setup().service.start('jellyfin-stat-jellyfin_stat-20200101-000000', 'jellyfin_stat'))).toBe('not_found');
    expect(await refusal(setup({ busyReason: async () => 'restore.backupRunning' as const }).service.start(ID, 'jellyfin_stat'))).toBe('busy');
    expect(await refusal(setup({}, { migrationsOf: async () => null }).service.start(ID, 'jellyfin_stat'))).toBe('incompatible');
    expect(await refusal(setup({}, { migrationsOf: async () => { throw new Error('gzip abîmé'); } }).service.start(ID, 'jellyfin_stat'))).toBe('incompatible');

    const { service, calls } = setup();
    await service.start(ID, 'jellyfin_stat');
    expect(await refusal(service.start(ID, 'jellyfin_stat'))).toBe('busy');
    await service.whenIdle();
    expect(calls.filter((call) => call === 'pause')).toHaveLength(1);
  });

  it('abandonne sans toucher la base si la sauvegarde de sécurité échoue', async () => {
    const { service, calls, restoreSql } = setup({}, { run: async () => { throw new Error('disque plein'); } });
    await service.start(ID, 'jellyfin_stat');
    await service.whenIdle();
    expect(restoreSql).not.toHaveBeenCalled();
    expect(calls).toEqual(['pause', 'reprise']);
    expect(service.status()).toMatchObject({ state: 'failed', step: 'safety_backup', rolledBack: false, safetyBackupId: null });
    expect(service.status()?.error).toContain('disque plein');
    expect(service.status()).toMatchObject({ errorKey: 'restore.safetyBackupFailed', errorParams: { reason: 'disque plein' } });
  });

  it('recharge la sauvegarde de sécurité après un échec, et le dit si ce retour échoue aussi', async () => {
    const failing = setup({ rebuildStats: async () => { throw new Error('statistiques impossibles'); } });
    await failing.service.start(ID, 'jellyfin_stat');
    await failing.service.whenIdle();
    expect(failing.calls).toContain(`charge /sauvegardes/${SAFETY}.sql.gz`);
    expect(failing.calls.at(-1)).toBe('reprise');
    expect(failing.service.status()).toMatchObject({ state: 'failed', step: 'rollback', rolledBack: true, error: 'statistiques impossibles' });

    let loads = 0;
    const broken = setup({
      restoreSql: async () => {
        loads += 1;
        throw new Error(loads === 1 ? 'mariadb a échoué' : 'serveur arrêté');
      },
    });
    await broken.service.start(ID, 'jellyfin_stat');
    await broken.service.whenIdle();
    expect(broken.service.status()).toMatchObject({ state: 'failed', rolledBack: false });
    expect(broken.service.status()?.error).toBe(
      `mariadb a échoué. Rolling back to the safety backup failed (serveur arrêté): restore it from the command line with the file ${SAFETY}.sql.gz.`,
    );
    expect(broken.service.status()).toMatchObject({
      errorKey: 'restore.rollbackFailed',
      errorParams: { cause: 'mariadb a échoué', reason: 'serveur arrêté', file: `${SAFETY}.sql.gz` },
    });
    expect(broken.calls.at(-1)).toBe('reprise');
  });

  it('garde le compte, les sessions et les paramètres de ce serveur (reprise d’une autre installation)', async () => {
    const snapshot = { account: [], sessions: [], backupRuns: [], settings: [] };
    const localState = {
      capture: vi.fn(async () => snapshot),
      restore: vi.fn(async () => undefined),
    };
    const { service, calls } = setup({ localState });
    localState.capture.mockImplementation(async () => {
      calls.push('mise de côté');
      return snapshot;
    });
    localState.restore.mockImplementation(async () => {
      calls.push('remise');
    });
    const onSucceeded = vi.fn(async () => {
      calls.push('fin');
    });
    await service.start(ID, 'jellyfin_stat', { keepLocalState: true, onSucceeded });
    await service.whenIdle();
    expect(calls).toEqual([
      'pause',
      'sécurité',
      'mise de côté',
      `charge /sauvegardes/${ID}.sql.gz`,
      'migrations',
      'lignes en cours',
      'remise',
      'statistiques',
      'fin',
      'reprise',
    ]);
    expect(localState.restore).toHaveBeenCalledWith(snapshot);
    expect(service.status()).toMatchObject({ state: 'succeeded' });
  });

  it('revient à l’état d’avant si la dernière action échoue', async () => {
    const localState = { capture: vi.fn(async () => ({ account: [], sessions: [], backupRuns: [], settings: [] })), restore: vi.fn(async () => undefined) };
    const { service, calls } = setup({ localState });
    await service.start(ID, 'jellyfin_stat', { keepLocalState: true, onSucceeded: async () => { throw new Error('marque impossible'); } });
    await service.whenIdle();
    expect(calls).toContain(`charge /sauvegardes/${SAFETY}.sql.gz`);
    expect(service.status()).toMatchObject({ state: 'failed', rolledBack: true, error: 'marque impossible' });
  });
});
