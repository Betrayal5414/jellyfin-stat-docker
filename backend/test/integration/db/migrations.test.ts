import { afterAll, describe, expect, it } from 'vitest';
import {
  MIGRATIONS,
  getPendingMigrations,
  migrateDownToEmpty,
  migrateToLatest,
} from '../../../src/db/migrator.js';
import { createTestDatabase, listTables } from '../support/database.js';

const EXPECTED_TABLES = [
  'app_account',
  'app_settings',
  'auth_sessions',
  'backup_runs',
  'devices',
  'import_issues',
  'import_runs',
  'libraries',
  'media_files',
  'media_items',
  'playback_events',
  'playback_sessions',
  'stat_watch_sessions',
  'stat_watches',
  'sync_jobs',
  'sync_runs',
  'sync_state',
  'users',
];

const db = createTestDatabase();
afterAll(() => db.destroy());

describe('migrations', () => {
  it('crée toutes les tables du schéma et ne laisse aucune migration en attente', async () => {
    const tables = await listTables(db);
    expect(tables.filter((t) => !t.startsWith('kysely_'))).toEqual(EXPECTED_TABLES);
    expect(await getPendingMigrations(db)).toEqual([]);
  });

  it('est idempotente : une seconde exécution ne fait rien', async () => {
    expect(await migrateToLatest(db)).toEqual([]);
  });

  it('peut être entièrement annulée puis réappliquée (développement et test)', async () => {
    const down = await migrateDownToEmpty(db);
    expect(down).toHaveLength(Object.keys(MIGRATIONS).length);
    expect((await listTables(db)).filter((t) => !t.startsWith('kysely_'))).toEqual([]);

    const up = await migrateToLatest(db);
    expect(up.map((r) => r.status)).toEqual(Object.keys(MIGRATIONS).map(() => 'Success'));
    expect((await listTables(db)).filter((t) => !t.startsWith('kysely_'))).toEqual(EXPECTED_TABLES);
  });
});
