import { sql } from 'kysely';
import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { MIGRATIONS, getPendingMigrations, migrateToLatest } from '../db/migrator.js';
import { waitForDatabase } from '../db/wait-for-database.js';
import { writeSqlBackup } from '../services/backups/backup-service.js';
import { backupBeforeMigrations } from '../services/backups/before-migration.js';
import { hasFlag, runCli } from './support.js';

/**
 * Applique les migrations en attente (développement et production). Sans effet si tout est à jour.
 * Options (démarrage de l'image Docker) :
 * - `--wait-db=<secondes>` : attend que la base réponde (MariaDB démarre parfois après l'application) ;
 * - `--backup-first` : sauvegarde SQL d'une base déjà remplie avant de la migrer ; si la sauvegarde
 *   échoue, rien n'est migré.
 */
function waitSeconds(): number {
  const option = process.argv.slice(2).find((arg) => arg.startsWith('--wait-db='));
  const seconds = option ? Number(option.slice('--wait-db='.length)) : 0;
  if (!Number.isInteger(seconds) || seconds < 0) throw new Error('--wait-db attend un nombre entier de secondes.');
  return seconds;
}

await runCli(async () => {
  const config = loadConfig();
  const wait = waitSeconds();
  const db = createDatabase(config.db);
  try {
    console.log(`Base : ${config.db.name} (${config.appEnv})`);
    await waitForDatabase(() => sql`SELECT 1`.execute(db), {
      seconds: wait,
      target: `${config.db.host}:${config.db.port}/${config.db.name}`,
    });

    if (hasFlag('--backup-first')) {
      const pending = await getPendingMigrations(db);
      try {
        const file = await backupBeforeMigrations(pending, Object.keys(MIGRATIONS).length, () =>
          writeSqlBackup({ tools: config.backupTools, db: config.db }, config.backupDir, new Date()),
        );
        if (file) console.log(`Sauvegarde avant migration : ${file}`);
      } catch (error) {
        throw new Error(`Sauvegarde avant migration impossible : ${error instanceof Error ? error.message : String(error)}. Rien n'a été migré.`, { cause: error });
      }
    }

    const results = await migrateToLatest(db);
    if (results.length === 0) {
      console.log('Schéma déjà à jour.');
    }
    for (const result of results) {
      console.log(`  ${result.status === 'Success' ? '✔' : '✖'} ${result.migrationName}`);
    }
  } finally {
    await db.destroy();
  }
});
