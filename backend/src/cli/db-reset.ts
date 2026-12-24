import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { migrateDownToEmpty, migrateToLatest } from '../db/migrator.js';
import { hasFlag, runCli } from './support.js';

/**
 * Réinitialise le schéma (toutes les données de la base sont supprimées).
 * Interdit en production. Exige une confirmation explicite : `npm run db:reset -- --confirm`.
 */
await runCli(async () => {
  const config = loadConfig();
  if (config.appEnv === 'production') {
    throw new Error('db:reset is not allowed in production.');
  }
  if (!hasFlag('--confirm')) {
    console.error(
      `This command deletes all data in the database “${config.db.name}”.\n` +
        'Run again with confirmation: npm run db:reset -- --confirm',
    );
    process.exit(1);
  }

  const db = createDatabase(config.db);
  try {
    await migrateDownToEmpty(db);
    const results = await migrateToLatest(db);
    console.log(`Database “${config.db.name}” reset (${results.length} migrations applied).`);
  } finally {
    await db.destroy();
  }
});
