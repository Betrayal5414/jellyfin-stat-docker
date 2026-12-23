import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { invocationDirectory, loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrations } from '../db/migrator.js';
import { BackupRepository } from '../repositories/backup.repository.js';
import { SystemRepository } from '../repositories/system.repository.js';
import { runRestore } from '../services/backups/mariadb-tools.js';
import { runCli } from './support.js';

/**
 * Restauration d'une sauvegarde SQL (`.sql.gz` ou `.sql`) dans la base de `backend/.env`.
 *
 *   npm run backup:restore -- --file <fichier>                      (affiche ce qui serait fait)
 *   npm run backup:restore -- --file <fichier> --confirm <DB_NAME>  (restaure)
 *
 * Le contenu actuel de la base est **remplacé** par celui de la sauvegarde. Arrêter le backend
 * avant (en production : `systemctl --user stop …`), puis le relancer. Un nom de fichier seul est
 * cherché dans le dossier des sauvegardes (BACKUP_DIR).
 */

function argument(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index > 0 ? process.argv[index + 1] : undefined;
}

function resolveFile(value: string, backupDir: string): string {
  const fromCwd = path.resolve(invocationDirectory(), value);
  if (existsSync(fromCwd)) return fromCwd;
  const fromBackups = path.resolve(backupDir, value);
  if (path.basename(value) === value && existsSync(fromBackups)) return fromBackups;
  throw new Error(`fichier introuvable : ${value}`);
}

function open(file: string): Readable {
  const raw = createReadStream(file);
  return file.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
}

/** Informations de l'en-tête de mariadb-dump (version du serveur, base d'origine). */
async function readHeader(file: string): Promise<{ database: string | null; server: string | null }> {
  const lines = createInterface({ input: open(file), crlfDelay: Infinity });
  let database: string | null = null;
  let server: string | null = null;
  let count = 0;
  for await (const line of lines) {
    database ??= /Database: (\S+)/.exec(line)?.[1] ?? null;
    server ??= /Server version\s+(\S+)/.exec(line)?.[1] ?? null;
    count += 1;
    if (count > 30 || (database && server)) break;
  }
  lines.close();
  return { database, server };
}

await runCli(async () => {
  const fileArg = argument('--file');
  if (!fileArg) throw new Error('Fichier attendu : npm run backup:restore -- --file <fichier> [--confirm <nom de la base>]');
  const config = loadConfig();
  const file = resolveFile(fileArg, config.backupDir);
  if (!/\.sql(\.gz)?$/.test(file)) throw new Error('seules les sauvegardes SQL (.sql.gz ou .sql) se restaurent ; l’export JSONL sert à la consultation.');

  const header = await readHeader(file);
  console.log(`Fichier          : ${file} (${(statSync(file).size / 1_048_576).toFixed(1)} Mo)`);
  console.log(`Base d'origine   : ${header.database ?? 'inconnue'} (MariaDB ${header.server ?? '?'})`);
  console.log(`Base à remplacer : ${config.db.name} (environnement ${config.appEnv})`);

  const confirm = argument('--confirm');
  if (confirm !== config.db.name) {
    if (confirm !== undefined) console.log(`\nConfirmation refusée : « ${confirm} » n’est pas le nom de la base visée (${config.db.name}).`);
    console.log('\nRien n’a été modifié. Le contenu actuel de la base sera REMPLACÉ par celui de la sauvegarde.');
    console.log('Arrêtez d’abord le backend, puis relancez avec :');
    console.log(`  npm run backup:restore -- --file ${fileArg} --confirm ${config.db.name}`);
    if (confirm !== undefined) process.exitCode = 1;
    return;
  }

  console.log('\nRestauration en cours…');
  const startedAt = Date.now();
  await runRestore({ tools: config.backupTools, db: config.db }, open(file));
  const db = createDatabase(config.db);
  try {
    // La sauvegarde contient sa propre ligne « en cours » (prise pendant l'écriture), sans objet.
    await new BackupRepository(db).deleteRunning();
    const overview = await new SystemRepository(db).overview();
    const pending = await getPendingMigrations(db);
    console.log(`Terminé en ${((Date.now() - startedAt) / 1000).toFixed(1)} s.`);
    console.log(JSON.stringify(overview.counts, null, 2));
    if (pending.length > 0) {
      console.log(`\nLa sauvegarde est antérieure à ${pending.length} migration(s) : lancez « npm run db:migrate » (ou prod:migrate) avant de redémarrer.`);
    }
  } finally {
    await db.destroy();
  }
});
