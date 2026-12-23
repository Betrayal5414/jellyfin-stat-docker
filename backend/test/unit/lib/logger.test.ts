import { describe, expect, it } from 'vitest';
import { REDACTION_CENSOR, createLogger } from '../../../src/lib/logger.js';

function captureLogs() {
  const lines: string[] = [];
  const destination = { write: (chunk: string) => void lines.push(chunk) };
  const logger = createLogger({ level: 'info', appEnv: 'test' }, destination);
  const entries = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, entries };
}

describe('logger', () => {
  it('écrit des logs JSON structurés avec le contexte applicatif', () => {
    const { logger, entries } = captureLogs();
    logger.info({ job: 'catalog_full' }, 'synchronisation terminée');
    const [entry] = entries();
    expect(entry).toMatchObject({ app: 'jellyfin-stat', env: 'test', job: 'catalog_full', msg: 'synchronisation terminée' });
    expect(typeof entry?.['time']).toBe('string');
  });

  it('masque les secrets, mots de passe, jetons et cookies', () => {
    const { logger, lines } = captureLogs();
    logger.info(
      {
        password: 'p1',
        apiKey: 'k1',
        jellyfin: { apiKey: 'k2', AccessToken: 't1' },
        login: { Pw: 'p2' },
        req: { headers: { authorization: 'MediaBrowser Token="t2"', cookie: 'jfs_session=c1' } },
      },
      'contrôle',
    );
    const output = lines.join('');
    for (const secret of ['p1', 'k1', 'k2', 't1', 'p2', 't2', 'c1']) {
      expect(output).not.toContain(`${secret}"`);
      expect(output).not.toContain(`=${secret}`);
    }
    expect(output).toContain(REDACTION_CENSOR);
  });

  it('respecte le niveau de log configuré', () => {
    const { logger, lines } = captureLogs();
    logger.debug('détail ignoré');
    expect(lines).toHaveLength(0);
  });
});
