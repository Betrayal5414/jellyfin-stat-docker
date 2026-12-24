import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrations } from '../db/migrator.js';
import { demoIdentifiers } from '../integrations/demo/demo-catalog.js';
import { DEMO_CLEANUP_TABLES, DemoCleanupRepository, type DemoCleanupTable } from '../repositories/demo-cleanup.repository.js';
import { hasFlag, runCli } from './support.js';

const LABELS: Record<DemoCleanupTable, string> = {
  stat_watch_sessions: 'watch-session links',
  stat_watches: 'statistics watches',
  playback_events: 'playback events',
  playback_sessions: 'playback sessions',
  devices: 'devices',
  media_files: 'media files',
  media_items: 'media',
  auth_sessions: 'sign-in sessions',
  users: 'users',
  libraries: 'libraries',
};

/**
 * Retire d'une base de développement les données créées par le mode démonstration (bibliothèques
 * « Films » et « Séries » fictives, leurs médias, les 6 utilisateurs fictifs, leurs appareils,
 * sessions, événements et visionnages). Les données réelles ne sont pas touchées.
 * Usage : npm run db:clean-demo            (simulation : affiche ce qui serait supprimé)
 *         npm run db:clean-demo -- --apply (suppression, en une seule transaction)
 * Interdit en production.
 */
await runCli(async () => {
  const config = loadConfig();
  if (config.appEnv === 'production') throw new Error('db:clean-demo is not allowed in production.');
  const apply = hasFlag('--apply');

  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Pending migrations: ${pending.join(', ')}. Run “npm run db:migrate”.`);
    const repository = new DemoCleanupRepository(db);
    const ids = demoIdentifiers();
    const counts = apply ? await repository.delete(ids) : await repository.count(ids);
    const total = DEMO_CLEANUP_TABLES.reduce((sum, table) => sum + counts[table], 0);

    console.log(apply ? `Deleted (database “${config.db.name}”):` : `Dry run, nothing is deleted (database “${config.db.name}”):`);
    for (const table of DEMO_CLEANUP_TABLES) console.log(`  ${String(counts[table]).padStart(6)}  ${LABELS[table]}`);
    if (total === 0) console.log('No demo data found.');
    else if (!apply) console.log('\nTo delete: npm run db:clean-demo -- --apply');
  } finally {
    await db.destroy();
  }
});
