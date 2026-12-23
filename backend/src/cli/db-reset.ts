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
    throw new Error('db:reset est interdit en production.');
  }
  if (!hasFlag('--confirm')) {
    console.error(
      `Cette commande supprime toutes les données de la base « ${config.db.name} ».\n` +
        'Relancer avec confirmation : npm run db:reset -- --confirm',
    );
    process.exit(1);
  }

  const db = createDatabase(config.db);
  try {
    await migrateDownToEmpty(db);
    const results = await migrateToLatest(db);
    console.log(`Base « ${config.db.name} » réinitialisée (${results.length} migrations appliquées).`);
  } finally {
    await db.destroy();
  }
});
