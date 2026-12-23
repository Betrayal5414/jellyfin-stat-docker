import { stdin, stdout } from 'node:process';
import { ConfigError } from '../config/env.js';

/**
 * Exécute un point d'entrée en ligne de commande avec une gestion d'erreurs lisible.
 * Sans `keepAlive`, le processus se termine à la fin de `main` (code `process.exitCode`, 0 par défaut).
 */
export async function runCli(main: () => Promise<void>, options: { keepAlive?: boolean } = {}): Promise<void> {
  try {
    await main();
    // Sans argument : le code de sortie est `process.exitCode` (1 si la commande l'a signalé, 0 sinon).
    if (!options.keepAlive) process.exit();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      console.error('\nVérifiez backend/.env (modèle : backend/.env.example).');
    } else if (error instanceof Error) {
      console.error(`Erreur : ${error.message}`);
      // Toute la chaîne des causes : la dernière est souvent la vraie (refus de MariaDB, fichier absent…).
      for (let cause = error.cause; cause instanceof Error; cause = cause.cause) console.error(`Cause : ${cause.message}`);
    } else {
      console.error('Erreur inconnue', error);
    }
    process.exit(1);
  }
}

export function hasFlag(flag: string): boolean {
  return process.argv.slice(2).includes(flag);
}

/**
 * Saisie sans écho (mot de passe) : rien n'apparaît à l'écran ni dans l'historique du shell.
 * Exige un terminal interactif (refusé par Git Bash sous Windows : utiliser PowerShell ou une variable).
 */
export function promptHidden(question: string): Promise<string> {
  if (!stdin.isTTY) {
    throw new Error('Cette commande doit être lancée dans un terminal interactif.');
  }
  return new Promise((resolve, reject) => {
    let value = '';
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const finish = (error?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003') return finish(new Error('Saisie annulée.'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    stdin.on('data', onData);
  });
}

/** `true` si la commande peut poser une question à l'écran. */
export function isInteractive(): boolean {
  return stdin.isTTY === true;
}
