import { loadConfig } from '../config/env.js';
import { buildDependencies } from '../container.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrations } from '../db/migrator.js';
import { createLogger } from '../lib/logger.js';
import { replayDemoHistory } from '../services/sync/demo-history.js';
import { runCli } from './support.js';

/**
 * Données de démonstration (développement uniquement) : catalogue fictif, puis N jours de lectures
 * simulées rejouées dans la même chaîne que les vraies lectures.
 * Usage : npm run db:seed:demo -- [--days 7]  (environ 20 s par jour simulé)
 * Refuse de s'exécuter hors développement ou démonstration, sans DATA_SOURCE=demo, ou sur une base
 * qui contient déjà des lectures qui ne viennent pas de la démonstration.
 */
await runCli(async () => {
  const config = loadConfig();
  if (config.appEnv !== 'development' && config.appEnv !== 'demo') {
    throw new Error('db:seed:demo is reserved for the development and demo environments.');
  }
  if (config.dataSource !== 'demo') {
    throw new Error('db:seed:demo requires DATA_SOURCE=demo (so as not to mix real and fictitious data).');
  }
  const daysArg = process.argv.indexOf('--days');
  const days = daysArg > 0 ? Number(process.argv[daysArg + 1]) : 7;
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('--days must be an integer between 1 and 365.');

  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Pending migrations: ${pending.join(', ')}. Run “npm run db:migrate”.`);
    const real = await db
      .selectFrom('playback_sessions')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('source', '!=', 'demo')
      .executeTakeFirstOrThrow();
    if (Number(real.n) > 0) {
      throw new Error(
        `The database “${config.db.name}” contains ${real.n} real session(s): reset it first (npm run db:reset -- --confirm).`,
      );
    }

    const deps = buildDependencies(config, createLogger({ level: 'warn', appEnv: config.appEnv }), db);
    console.log('1/2 Demo catalogue…');
    const catalog = await deps.scheduler.runOnce('catalog_full', 'manual');
    if (catalog.status !== 'success') throw new Error(`Catalogue sync failed: ${catalog.error}`);

    console.log(`2/2 Simulated plays over ${days} day(s)…`);
    await deps.sessionBuilder.initialize();
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    const stats = await replayDemoHistory(deps.eventStore, deps.sessionBuilder, {
      from,
      to,
      stepMs: 60_000,
      onProgress: (done, total) => process.stdout.write(`\r   ${Math.round((done / total) * 100)} %`),
    });
    await deps.eventStore.flushPending();
    const sessions = await db
      .selectFrom('playback_sessions')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    console.log(`\nFinished: ${stats.events} events, ${sessions.n} demo sessions.`);
  } finally {
    await db.destroy();
  }
});
