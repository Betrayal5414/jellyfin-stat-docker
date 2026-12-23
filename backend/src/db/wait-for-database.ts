import { setTimeout as delay } from 'node:timers/promises';

/** Refus de MariaDB qu'aucune attente ne corrigera : identifiants ou nom de base erronés. */
const REFUSALS = new Set(['ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR']);
const RETRY_MS = 2000;

export interface WaitForDatabaseOptions {
  /** Délai d'attente total ; 0 : un seul essai. */
  seconds: number;
  /** Base visée, pour les messages : hôte:port/nom. */
  target: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
}

/**
 * Attend que la base réponde (au démarrage d'un conteneur, MariaDB peut être encore en route).
 * Un refus d'accès arrête tout de suite ; sinon, après le délai, la dernière erreur reçue est donnée comme cause.
 */
export async function waitForDatabase(check: () => Promise<unknown>, options: WaitForDatabaseOptions): Promise<void> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? delay;
  const deadline = now() + options.seconds * 1000;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (typeof code === 'string' && REFUSALS.has(code)) {
        throw new Error(`La base refuse la connexion (${options.target}) : vérifiez DB_USER, DB_PASSWORD et DB_NAME.`, { cause: error });
      }
      if (now() >= deadline) throw new Error(`Base de données injoignable (${options.target}).`, { cause: error });
    }
    await sleep(RETRY_MS);
  }
}
