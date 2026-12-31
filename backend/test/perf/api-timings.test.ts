import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LibraryListResponse, UserListResponse } from '@contracts';
import { Kysely, MysqlDialect, CompiledQuery } from 'kysely';
import { createPool } from 'mysql2';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildDependencies } from '../../src/container.js';
import type { Database } from '../../src/db/schema.js';
import { JellystatImporter } from '../../src/importers/jellystat/importer.js';
import { createLogger } from '../../src/lib/logger.js';
import { ensureTestAccount } from '../integration/support/account.js';
import { loadTestConfig } from '../integration/support/test-env.js';

/**
 * Temps de réponse des adresses appelées par les pages principales, sur l'export Jellystat réel
 * importé dans la base de test (phase 23). Objectif : moins de 300 ms par adresse (médiane).
 * Chaque requête SQL est chronométrée pour repérer les plus lentes.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const EXPORT = path.resolve(here, '../../../doc/jellystat-export.jsonl');
/** Rapport de la dernière mesure (non versionné). */
const REPORT = path.resolve(here, '../../perf-report.md');
/** Fin de l'export (23/11/2026 vers 3 h UTC) : « maintenant » pour les périodes relatives. */
const NOW = new Date('2026-11-23T12:00:00.000Z');
const BUDGET_MS = 300;
const RUNS = 5;
const PASSWORD = 'secours-tres-long-123';

const config = loadTestConfig();
const queries: { sql: string; ms: number }[] = [];
const pool = createPool({
  host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password, database: config.db.name,
  charset: 'utf8mb4', timezone: 'Z', supportBigNumbers: true, bigNumberStrings: false, decimalNumbers: true, jsonStrings: true, connectionLimit: 5,
});
const db = new Kysely<Database>({
  dialect: new MysqlDialect({ pool, onCreateConnection: async (c) => void (await c.executeQuery(CompiledQuery.raw("SET time_zone = '+00:00'"))) }),
  log: (event) => {
    if (event.level === 'query') queries.push({ sql: event.query.sql, ms: event.queryDurationMillis });
  },
});
const logger = createLogger({ level: 'silent', appEnv: 'test' });
afterAll(() => db.destroy());

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

describe.skipIf(!existsSync(EXPORT))('temps de réponse sur l’export réel', () => {
  it('reste sous 300 ms par adresse des pages principales', async () => {
    const importStart = performance.now();
    const report = await new JellystatImporter(db, logger, () => NOW).run(EXPORT, 'apply');
    const deps = buildDependencies(config, logger, db, { now: () => NOW });
    await deps.statsUpdater.refreshPending();
    const importMs = performance.now() - importStart;

    const app = createApp(deps);
    await ensureTestAccount(db, 'secours', PASSWORD);
    const login = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'jellyfin-stat').send({ username: 'secours', password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
    const get = (url: string) => request(app).get(`/api/v1${url}`).set('Cookie', cookie);

    // Entités réelles pour les fiches : l'utilisateur, le film, la série et la bibliothèque les plus regardés.
    const user = ((await get('/users')).body as UserListResponse).items[0]?.user.id;
    const library = ((await get('/libraries')).body as LibraryListResponse).items.sort((a, b) => b.watchCount - a.watchCount)[0]?.id;
    const movie = (await get('/stats/top-media?type=Movie&limit=1')).body.items[0]?.media.id as string;
    const series = (await get('/stats/top-media?type=Series&limit=1')).body.items[0]?.media.id as string;
    const d30 = 'from=2026-10-25&to=2026-11-23';
    const y12 = 'from=2025-12-01&to=2026-11-23';

    const pages: Record<string, string[]> = {
      'Tableau de bord (30 jours)': [
        `/stats/overview?${d30}`, `/stats/timeseries?${d30}&granularity=day`, `/stats/top-media?${d30}&type=Movie&limit=5`,
        `/stats/top-media?${d30}&type=Series&limit=5`, `/stats/play-methods?${d30}`, `/stats/top-clients?${d30}&limit=100`,
        `/history/watches?${d30}&limit=8&includeShort=false`, '/items/recently-added?type=Movie', '/items/recently-added?type=Episode',
      ],
      'Tableau de bord (tout)': [
        '/stats/overview', '/stats/timeseries?granularity=month', '/stats/top-media?type=Movie&limit=5', '/stats/top-media?type=Series&limit=5',
        '/stats/play-methods', '/stats/top-clients?limit=100', '/history/watches?limit=8&includeShort=false',
      ],
      Historique: [
        '/history/watches?limit=50&offset=0&sort=startedAt&order=desc&includeShort=false',
        '/history/watches?limit=50&offset=2000&sort=startedAt&order=desc&includeShort=false',
        '/history/watches?limit=50&sort=playDuration&order=desc&includeShort=false',
        '/history/watches?limit=50&q=the&includeShort=false', '/history/filters', '/settings/stats',
      ],
      Utilisateurs: ['/users', `/users?${d30}`],
      'Fiche utilisateur': [
        `/users/${user}/stats`, `/stats/overview?userId=${user}`, `/stats/timeseries?userId=${user}&granularity=month`,
        `/stats/heatmap?userId=${user}`, `/stats/top-media?userId=${user}&type=Movie&limit=10`, `/history/watches?userId=${user}&limit=10&includeShort=false`,
        `/stats/top-users?limit=100`,
      ],
      'Films et séries': ['/items?type=Movie&limit=60', '/items?type=Series&limit=60', '/items/unwatched?addedMonths=3', '/items/unwatched?unwatchedMonths=12'],
      'Fiche film': [`/items/${movie}`, `/items/${movie}/stats`, `/stats/overview?itemId=${movie}`, `/stats/timeseries?itemId=${movie}&granularity=month`, `/history/watches?itemId=${movie}&limit=10&includeShort=false`],
      'Fiche série': [`/items/${series}`, `/items/${series}/stats`, `/items/${series}/episodes`, `/stats/overview?itemId=${series}`],
      Bibliothèques: ['/libraries', `/libraries/${library}/stats`, `/stats/overview?libraryId=${library}`],
      Rapports: [
        `/stats/timeseries?${y12}&granularity=month`, `/stats/compare?${y12}&granularity=month&by=user`, `/stats/heatmap?${y12}`,
        `/stats/top-users?${y12}&limit=100`, `/stats/genres?${y12}`,
      ],
    };

    const rows: { page: string; url: string; status: number; median: number; max: number; slowSql: number; sql: string }[] = [];
    for (const [page, urls] of Object.entries(pages)) {
      for (const url of urls) {
        const first = await get(url); // échauffement (caches de MariaDB)
        const times: number[] = [];
        queries.length = 0;
        for (let run = 0; run < RUNS; run += 1) {
          const start = performance.now();
          await get(url);
          times.push(performance.now() - start);
        }
        const slowest = [...queries].sort((a, b) => b.ms - a.ms)[0];
        rows.push({ page, url, status: first.status, median: median(times), max: Math.max(...times), slowSql: slowest?.ms ?? 0, sql: slowest?.sql.slice(0, 160) ?? '' });
      }
    }

    const lines = [
      `Import : ${report.tables['jf_playback_activity']?.imported ?? '?'} lectures en ${(importMs / 1000).toFixed(1)} s (statistiques comprises)`,
      '| Page | Adresse | Statut | Médiane (ms) | Max (ms) | Requête SQL la plus lente (ms) |',
      '|---|---|---|---|---|---|',
      ...rows.map((r) => `| ${r.page} | \`${r.url}\` | ${r.status} | ${r.median.toFixed(0)} | ${r.max.toFixed(0)} | ${r.slowSql.toFixed(0)} |`),
      '',
      'Requêtes SQL les plus lentes :',
      ...[...rows].sort((a, b) => b.slowSql - a.slowSql).slice(0, 8).map((r) => `- ${r.slowSql.toFixed(0)} ms (${r.url}) : ${r.sql}`),
    ];
    writeFileSync(REPORT, `# Temps de réponse de l'API (${new Date().toISOString()})\n\n${lines.join('\n')}\n`);

    expect(rows.filter((r) => r.status !== 200)).toEqual([]);
    expect(rows.filter((r) => r.median > BUDGET_MS).map((r) => `${r.url} : ${r.median.toFixed(0)} ms`)).toEqual([]);
  });
});
