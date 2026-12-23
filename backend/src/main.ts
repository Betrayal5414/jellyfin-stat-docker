import type { Server } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { buildDependencies } from './container.js';
import { createDatabase, pingDatabase } from './db/database.js';
import { getPendingMigrations } from './db/migrator.js';
import { createLogger } from './lib/logger.js';
import { runCli } from './cli/support.js';
import { APP_VERSION } from './version.js';

/**
 * Démarrage du backend. Refuse de démarrer si la base est injoignable ou si des migrations
 * sont en attente (elles s'appliquent explicitement : `npm run db:migrate`).
 */
await runCli(async () => {
  const config = loadConfig();
  const logger = createLogger({ level: config.log.level, appEnv: config.appEnv });
  const db = createDatabase(config.db);

  if (!(await pingDatabase(db))) {
    await db.destroy();
    throw new Error(`Base de données injoignable (${config.db.host}:${config.db.port}/${config.db.name}).`);
  }
  const pending = await getPendingMigrations(db);
  if (pending.length > 0) {
    await db.destroy();
    throw new Error(`Migrations en attente : ${pending.join(', ')}. Lancer « npm run db:migrate ».`);
  }

  if (config.obsoleteVariables.length > 0) {
    logger.warn(
      { variables: config.obsoleteVariables },
      'variables retirées présentes dans backend/.env (ignorées) : les supprimer. Le compte et la connexion Jellyfin se gèrent dans l’application.',
    );
  }

  const deps = buildDependencies(config, logger, db);
  const app = createApp(deps);
  const server: Server = await new Promise((resolve, reject) => {
    const instance = app.listen(config.server.port, config.server.host, (error?: Error) =>
      error ? reject(error) : resolve(instance),
    );
  });
  logger.info(
    { version: APP_VERSION, host: config.server.host, port: config.server.port, basePath: config.server.basePath || '/' },
    'backend démarré',
  );

  // Premier lancement : sans compte, le code de configuration est écrit dans les journaux.
  await deps.setup.initialize();
  // Sessions restées ouvertes (arrêt pendant une lecture), puis suivi des lectures en temps réel.
  await deps.sessionBuilder.initialize();
  deps.realtime.start();
  // Synchronisations planifiées (catalogue, rattrapage par le journal d'activité).
  await deps.scheduler.start();
  // Statistiques : sessions terminées prises en compte chaque minute (reconstruction complète : tâche stats_rebuild).
  await deps.statsUpdater.start();
  // Mises à jour : relit une installation en cours, puis vérifie les Releases toutes les 6 h (production).
  await deps.updates.start();

  // Arrêt propre : systemd envoie SIGTERM (ou SIGQUIT selon le modèle de service), Ctrl+C envoie SIGINT.
  // Le suivi s'arrête d'abord, puis les événements en attente sont écrits avant de fermer la base.
  let stopping = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'arrêt en cours');
    server.close(() => {
      void deps.scheduler
        .stop()
        .then(() => deps.statsUpdater.stop())
        .then(() => deps.updates.stop())
        .then(() => deps.realtime.stop())
        .then(() => deps.eventStore.flushPending())
        .catch((error: unknown) => logger.error({ err: error }, "erreur pendant l'arrêt du suivi"))
        .finally(() =>
          db.destroy().finally(() => {
            logger.info('backend arrêté');
            process.exit(0);
          }),
        );
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGQUIT'] as const) process.on(signal, shutdown);
}, { keepAlive: true });
