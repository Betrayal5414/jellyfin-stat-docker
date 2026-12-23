import type { Kysely } from 'kysely';
import { Migrator, NO_MIGRATIONS, type Migration, type MigrationResult } from 'kysely/migration';
import * as m0001 from './migrations/0001-settings-and-auth.js';
import * as m0002 from './migrations/0002-catalog.js';
import * as m0003 from './migrations/0003-playback.js';
import * as m0004 from './migrations/0004-stats.js';
import * as m0005 from './migrations/0005-jobs-imports-backups.js';
import * as m0006 from './migrations/0006-compress-event-payload.js';
import * as m0007 from './migrations/0007-compress-media-streams.js';
import * as m0008 from './migrations/0008-hidden-sessions-and-job-hour.js';
import * as m0009 from './migrations/0009-app-account.js';
import * as m0010 from './migrations/0010-imported-start-position.js';
import * as m0011 from './migrations/0011-watch-date.js';
import * as m0012 from './migrations/0012-recovery-codes.js';
import * as m0013 from './migrations/0013-replaced-media.js';
import * as m0014 from './migrations/0014-recovery-phrase.js';
import * as m0015 from './migrations/0015-deferred-start-position.js';
import * as m0016 from './migrations/0016-activity-log-links.js';

/**
 * Migrations versionnées, dans l'ordre. Une migration publiée n'est jamais modifiée :
 * toute évolution du schéma passe par une nouvelle migration.
 */
export const MIGRATIONS: Readonly<Record<string, Migration>> = {
  '0001-settings-and-auth': m0001,
  '0002-catalog': m0002,
  '0003-playback': m0003,
  '0004-stats': m0004,
  '0005-jobs-imports-backups': m0005,
  '0006-compress-event-payload': m0006,
  '0007-compress-media-streams': m0007,
  '0008-hidden-sessions-and-job-hour': m0008,
  '0009-app-account': m0009,
  '0010-imported-start-position': m0010,
  '0011-watch-date': m0011,
  '0012-recovery-codes': m0012,
  '0013-replaced-media': m0013,
  '0014-recovery-phrase': m0014,
  '0015-deferred-start-position': m0015,
  '0016-activity-log-links': m0016,
};

export class MigrationError extends Error {
  constructor(
    message: string,
    readonly results: readonly MigrationResult[],
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

function createMigrator<DB>(db: Kysely<DB>): Migrator {
  return new Migrator({ db, provider: { getMigrations: async () => MIGRATIONS } });
}

export async function migrateToLatest<DB>(db: Kysely<DB>): Promise<readonly MigrationResult[]> {
  const { error, results = [] } = await createMigrator(db).migrateToLatest();
  if (error) {
    throw new MigrationError('Échec des migrations', results, { cause: error });
  }
  return results;
}

/** Annule toutes les migrations (bases de développement et de test uniquement : voir cli/db-reset). */
export async function migrateDownToEmpty<DB>(db: Kysely<DB>): Promise<readonly MigrationResult[]> {
  const { error, results = [] } = await createMigrator(db).migrateTo(NO_MIGRATIONS);
  if (error) {
    throw new MigrationError('Échec de l\'annulation des migrations', results, { cause: error });
  }
  return results;
}

export async function getPendingMigrations<DB>(db: Kysely<DB>): Promise<string[]> {
  const migrations = await createMigrator(db).getMigrations();
  return migrations.filter((m) => m.executedAt === undefined).map((m) => m.name);
}
