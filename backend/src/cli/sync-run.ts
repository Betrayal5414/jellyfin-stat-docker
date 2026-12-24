import { loadConfig } from '../config/env.js';
import { buildDependencies } from '../container.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrations } from '../db/migrator.js';
import { createLogger } from '../lib/logger.js';
import { JOB_NAMES } from '../services/sync/jobs.js';
import { runCli } from './support.js';

/**
 * Exécute immédiatement une tâche de synchronisation et affiche son résultat.
 * Usage : npm run sync:run -- catalog_full | catalog_recent | activity_reconcile | stats_rebuild | backup
 */
await runCli(async () => {
  const name = process.argv[2];
  if (!name || !(JOB_NAMES as readonly string[]).includes(name)) {
    throw new Error(`Task expected: ${JOB_NAMES.join(', ')}.`);
  }
  const config = loadConfig();
  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Pending migrations: ${pending.join(', ')}. Run “npm run db:migrate”.`);
    const deps = buildDependencies(config, createLogger({ level: 'warn', appEnv: config.appEnv }), db);
    console.log(`Task ${name} (${config.dataSource}, database ${config.db.name})…`);
    const result = await deps.scheduler.runOnce(name, 'manual');
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'success') process.exitCode = 1;
  } finally {
    await db.destroy();
  }
});
