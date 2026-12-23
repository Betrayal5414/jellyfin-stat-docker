import { spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { childProcessEnv, type AppConfig } from '../../config/env.js';

/**
 * Lancement des outils MariaDB (`mariadb-dump`, `mariadb`) :
 * - sans shell (arguments passés tels quels, aucune interprétation) ;
 * - mot de passe dans la variable `MYSQL_PWD` du processus enfant, **jamais sur la ligne de
 *   commande** (visible par tous les utilisateurs du serveur avec `ps`) ;
 * - les messages d'erreur de l'outil sont repris (sans le mot de passe, qu'ils ne contiennent pas).
 */

export interface MariadbTarget {
  tools: AppConfig['backupTools'];
  db: Pick<AppConfig['db'], 'name' | 'user' | 'password'>;
}

export class MariadbToolError extends Error {}

const connectionArgs = (target: MariadbTarget) => [
  `--host=${target.tools.host}`,
  `--port=${target.tools.port}`,
  `--user=${target.db.user}`,
  '--default-character-set=utf8mb4',
];

/** Sauvegarde SQL complète et cohérente (une transaction, sans verrouiller les tables InnoDB). */
export function dumpArgs(target: MariadbTarget): string[] {
  return [...target.tools.dump.slice(1), ...connectionArgs(target), '--single-transaction', '--quick', '--hex-blob', target.db.name];
}

export function restoreArgs(target: MariadbTarget): string[] {
  return [...target.tools.client.slice(1), ...connectionArgs(target), target.db.name];
}

/** Écrit la sauvegarde SQL dans `output` (flux non fermé par l'outil : à la charge de l'appelant). */
export function runDump(target: MariadbTarget, output: Writable, signal?: AbortSignal): Promise<void> {
  return run(target.tools.dump[0]!, dumpArgs(target), target.db.password, { output, ...(signal ? { signal } : {}) });
}

/** Rejoue un fichier SQL (lu depuis `input`) dans la base cible. */
export function runRestore(target: MariadbTarget, input: Readable): Promise<void> {
  return run(target.tools.client[0]!, restoreArgs(target), target.db.password, { input });
}

function run(command: string, args: string[], password: string, io: { output?: Writable; input?: Readable; signal?: AbortSignal }): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: childProcessEnv({ MYSQL_PWD: password }),
      stdio: [io.input ? 'pipe' : 'ignore', io.output ? 'pipe' : 'ignore', 'pipe'],
      windowsHide: true,
      ...(io.signal ? { signal: io.signal } : {}),
    });
    let stderr = '';
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    const transfers: Promise<void>[] = [];
    if (io.output && child.stdout) transfers.push(pipeline(child.stdout, io.output, { end: false }));
    if (io.input && child.stdin) transfers.push(pipeline(io.input, child.stdin));

    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(error);
    };
    child.on('error', (error: NodeJS.ErrnoException) => {
      fail(
        error.code === 'ENOENT'
          ? new MariadbToolError(`outil introuvable : « ${command} » (voir BACKUP_DUMP_COMMAND et BACKUP_CLIENT_COMMAND dans backend/.env)`)
          : error,
      );
    });
    child.on('close', (code) => {
      Promise.all(transfers).then(
        () => {
          if (settled) return;
          settled = true;
          if (code === 0) resolve();
          else reject(new MariadbToolError(`${command} a échoué (code ${code ?? '?'}) : ${stderr.trim() || 'aucun message'}`));
        },
        (error: unknown) => fail(error instanceof Error ? error : new Error(String(error))),
      );
    });
  });
}
