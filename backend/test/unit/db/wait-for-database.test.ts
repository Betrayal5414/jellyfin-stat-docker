import { describe, expect, it } from 'vitest';
import { waitForDatabase } from '../../../src/db/wait-for-database.js';

const TARGET = 'mariadb:3306/jellyfin_stat';

function mysqlError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** Horloge factice : chaque attente avance le temps sans attendre vraiment. */
function fakeClock() {
  let now = 0;
  const waits: number[] = [];
  return {
    waits,
    now: () => now,
    sleep: async (ms: number) => {
      waits.push(ms);
      now += ms;
    },
  };
}

describe('attente de la base au démarrage', () => {
  it('rend la main dès que la base répond', async () => {
    const clock = fakeClock();
    let calls = 0;
    await waitForDatabase(async () => {
      calls += 1;
      if (calls < 3) throw mysqlError('ECONNREFUSED', 'connect ECONNREFUSED');
    }, { seconds: 60, target: TARGET, ...clock });
    expect(calls).toBe(3);
    expect(clock.waits).toEqual([2000, 2000]);
  });

  it('abandonne après le délai, en donnant la dernière erreur reçue comme cause', async () => {
    const clock = fakeClock();
    const error = await waitForDatabase(async () => {
      throw mysqlError('ENOTFOUND', 'getaddrinfo ENOTFOUND mariadb');
    }, { seconds: 10, target: TARGET, ...clock }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(`Base de données injoignable (${TARGET}).`);
    expect(((error as Error).cause as Error).message).toBe('getaddrinfo ENOTFOUND mariadb');
  });

  it('s’arrête tout de suite sur un refus d’accès : attendre ne le corrigera pas', async () => {
    const clock = fakeClock();
    for (const code of ['ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR']) {
      const refusal = mysqlError(code, "Access denied for user 'jellyfin_stat'");
      const error = await waitForDatabase(async () => {
        throw refusal;
      }, { seconds: 60, target: TARGET, ...clock }).catch((e: unknown) => e);
      expect((error as Error).message, code).toMatch(/^La base refuse la connexion \(mariadb:3306\/jellyfin_stat\) : vérifiez DB_USER, DB_PASSWORD et DB_NAME\./);
      expect((error as Error).cause, code).toBe(refusal);
    }
    expect(clock.waits).toEqual([]);
  });

  it('essaie une seule fois sans délai d’attente', async () => {
    const clock = fakeClock();
    let calls = 0;
    const error = await waitForDatabase(async () => {
      calls += 1;
      throw mysqlError('ECONNREFUSED', 'connect ECONNREFUSED');
    }, { seconds: 0, target: TARGET, ...clock }).catch((e: unknown) => e);
    expect(calls).toBe(1);
    expect((error as Error).message).toMatch(/injoignable/);
  });
});
