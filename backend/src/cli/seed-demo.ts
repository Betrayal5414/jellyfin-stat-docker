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
    throw new Error('db:seed:demo est réservé aux environnements development et demo.');
  }
  if (config.dataSource !== 'demo') {
    throw new Error('db:seed:demo exige DATA_SOURCE=demo (pour ne pas mélanger données réelles et fictives).');
  }
  const daysArg = process.argv.indexOf('--days');
  const days = daysArg > 0 ? Number(process.argv[daysArg + 1]) : 7;
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('--days doit être un entier entre 1 et 365.');

  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Migrations en attente : ${pending.join(', ')}. Lancer « npm run db:migrate ».`);
    const real = await db
      .selectFrom('playback_sessions')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('source', '!=', 'demo')
      .executeTakeFirstOrThrow();
    if (Number(real.n) > 0) {
      throw new Error(
        `La base « ${config.db.name} » contient ${real.n} session(s) réelle(s) : réinitialisez-la d'abord (npm run db:reset -- --confirm).`,
      );
    }

    const deps = buildDependencies(config, createLogger({ level: 'warn', appEnv: config.appEnv }), db);
    console.log('1/2 Catalogue de démonstration…');
    const catalog = await deps.scheduler.runOnce('catalog_full', 'manual');
    if (catalog.status !== 'success') throw new Error(`Synchronisation du catalogue impossible : ${catalog.error}`);

    console.log(`2/2 Lectures simulées sur ${days} jour(s)…`);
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
    console.log(`\nTerminé : ${stats.events} événements, ${sessions.n} sessions de démonstration.`);
  } finally {
    await db.destroy();
  }
});
