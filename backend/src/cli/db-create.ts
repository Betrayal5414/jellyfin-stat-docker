import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { migrateToLatest } from '../db/migrator.js';
import { provision, testDatabaseOf } from '../db/provisioning.js';
import { hasFlag, isInteractive, promptHidden, runCli } from './support.js';

/**
 * Crée la base et l'utilisateur de l'application (si besoin), puis les tables (migrations).
 *
 *   npm run db:create                      (développement : compte root de Docker, sans question)
 *   npm run prod:db-create                 (production : mot de passe administrateur demandé)
 *   … -- --admin <compte>                  (compte administrateur, root par défaut)
 *   … -- --update-password                 (remet le mot de passe de backend/.env à un utilisateur existant)
 *
 * Base, utilisateur et mot de passe : ceux de backend/.env (DB_NAME, DB_USER, DB_PASSWORD).
 * Adresses autorisées : DB_USER_HOSTS (localhost et 127.0.0.1 par défaut). En développement, la
 * base des tests d'intégration (…_test) est créée aussi. Rien n'est jamais supprimé.
 */

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function argument(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index > 0 ? process.argv[index + 1] : undefined;
}

await runCli(async () => {
  // En développement, le mot de passe root de Docker se trouve dans docker/dev/.env.
  const dockerEnv = path.join(backendDir, '../docker/dev/.env');
  if (existsSync(dockerEnv)) process.loadEnvFile(dockerEnv);
  const config = loadConfig();
  const adminUser = argument('--admin') ?? config.provisioning.adminUser;
  let adminPassword = config.provisioning.adminPassword;
  if (adminPassword === null) {
    if (!isInteractive()) {
      throw new Error(
        'Mot de passe administrateur MariaDB attendu : lancez la commande dans un terminal interactif (PowerShell, SSH), ou définissez DB_ADMIN_PASSWORD le temps de la commande.',
      );
    }
    adminPassword = await promptHidden(`Mot de passe du compte administrateur MariaDB « ${adminUser} » : `);
  }

  const testDatabase = testDatabaseOf(config);
  const databases = [config.db.name, ...(testDatabase ? [testDatabase] : [])];
  console.log(`Serveur MariaDB : ${config.db.host}:${config.db.port} (environnement ${config.appEnv})`);
  console.log(`Base(s) : ${databases.join(', ')} — utilisateur : ${config.db.user}@${config.provisioning.userHosts.join(', ')}`);

  const steps = await provision(
    { host: config.db.host, port: config.db.port, user: adminUser, password: adminPassword },
    { databases, user: config.db.user, password: config.db.password, hosts: config.provisioning.userHosts, updatePassword: hasFlag('--update-password') },
  );
  for (const step of steps) console.log(`  ${step.outcome.padEnd(11)} ${step.action}`);

  // Les tables : migrations, avec le compte de l'application (vérifie aussi qu'il peut se connecter).
  const db = createDatabase(config.db);
  try {
    const results = await migrateToLatest(db);
    console.log(results.length === 0 ? '\nTables : déjà à jour.' : `\nTables : ${results.length} migration(s) appliquée(s).`);
    for (const result of results) console.log(`  ${result.status === 'Success' ? '✔' : '✖'} ${result.migrationName}`);
  } catch (error) {
    throw new Error(
      `l'utilisateur ${config.db.user} ne peut pas se connecter ou créer les tables. S'il existait déjà avec un autre mot de passe, relancez avec --update-password.`,
      { cause: error },
    );
  } finally {
    await db.destroy();
  }
  if (testDatabase) console.log(`\nBase de test ${testDatabase} : ses tables sont créées par les tests d'intégration eux-mêmes.`);
});
