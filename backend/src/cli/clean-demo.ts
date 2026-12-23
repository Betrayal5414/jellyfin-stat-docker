import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrations } from '../db/migrator.js';
import { demoIdentifiers } from '../integrations/demo/demo-catalog.js';
import { DEMO_CLEANUP_TABLES, DemoCleanupRepository, type DemoCleanupTable } from '../repositories/demo-cleanup.repository.js';
import { hasFlag, runCli } from './support.js';

const LABELS: Record<DemoCleanupTable, string> = {
  stat_watch_sessions: 'liens visionnage-session',
  stat_watches: 'visionnages statistiques',
  playback_events: 'événements de lecture',
  playback_sessions: 'sessions de lecture',
  devices: 'appareils',
  media_files: 'fichiers de médias',
  media_items: 'médias',
  auth_sessions: 'sessions de connexion',
  users: 'utilisateurs',
  libraries: 'bibliothèques',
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
  if (config.appEnv === 'production') throw new Error('db:clean-demo est interdit en production.');
  const apply = hasFlag('--apply');

  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Migrations en attente : ${pending.join(', ')}. Lancer « npm run db:migrate ».`);
    const repository = new DemoCleanupRepository(db);
    const ids = demoIdentifiers();
    const counts = apply ? await repository.delete(ids) : await repository.count(ids);
    const total = DEMO_CLEANUP_TABLES.reduce((sum, table) => sum + counts[table], 0);

    console.log(apply ? `Supprimé (base « ${config.db.name} ») :` : `Simulation, rien n'est supprimé (base « ${config.db.name} ») :`);
    for (const table of DEMO_CLEANUP_TABLES) console.log(`  ${String(counts[table]).padStart(6)}  ${LABELS[table]}`);
    if (total === 0) console.log('Aucune donnée de démonstration trouvée.');
    else if (!apply) console.log('\nPour supprimer : npm run db:clean-demo -- --apply');
  } finally {
    await db.destroy();
  }
});
