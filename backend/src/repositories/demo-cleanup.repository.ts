import { sql, type RawBuilder, type Transaction } from 'kysely';
import type { Db } from '../db/database.js';
import type { Database } from '../db/schema.js';
import type { DemoIdentifiers } from '../integrations/demo/demo-catalog.js';

/** Tables nettoyées, dans l'ordre de suppression (les clés étrangères l'imposent). */
export const DEMO_CLEANUP_TABLES = [
  'stat_watch_sessions',
  'stat_watches',
  'playback_events',
  'playback_sessions',
  'devices',
  'media_files',
  'media_items',
  'auth_sessions',
  'users',
  'libraries',
] as const;

export type DemoCleanupTable = (typeof DEMO_CLEANUP_TABLES)[number];

/** Nombre de lignes concernées, par table. */
export type DemoCleanupCounts = Record<DemoCleanupTable, number>;

type Executor = Db | Transaction<Database>;

const inList = (values: readonly (string | number)[]) => sql.join(values.length === 0 ? [''] : values);

/**
 * Données créées par le mode démonstration (identifiants calculés par `demoId`, sessions de source
 * `demo`). Sert uniquement à nettoyer une base de développement où le mode démo a été lancé.
 * Les identifiants Jellyfin réels sont aléatoires : ils ne peuvent pas coïncider avec ceux de la démo.
 */
export class DemoCleanupRepository {
  constructor(private readonly db: Db) {}

  /** Ce qui serait supprimé (simulation). */
  async count(ids: DemoIdentifiers): Promise<DemoCleanupCounts> {
    return this.run(this.db, ids, 'count');
  }

  /** Supprime tout, dans une seule transaction (rien n'est supprimé en cas d'erreur). */
  async delete(ids: DemoIdentifiers): Promise<DemoCleanupCounts> {
    return this.db.transaction().execute((trx) => this.run(trx, ids, 'delete'));
  }

  private async run(db: Executor, ids: DemoIdentifiers, mode: 'count' | 'delete'): Promise<DemoCleanupCounts> {
    const users = inList(ids.userIds);
    const items = inList(ids.itemIds);
    const libraries = inList(ids.libraryIds);
    const devices = inList(ids.deviceIds);

    // Sessions et visionnages de démonstration, identifiés avant toute suppression.
    const sessionRows = await db
      .selectFrom('playback_sessions')
      .select('id')
      .where(
        sql<boolean>`source = 'demo' OR user_id IN (${users}) OR item_id IN (${items}) OR library_id IN (${libraries}) OR device_id IN (${devices})`,
      )
      .execute();
    const sessions = inList(sessionRows.map((row) => row.id));
    const watchRows = await db
      .selectFrom('stat_watches')
      .select('id')
      .where(
        sql<boolean>`user_id IN (${users}) OR item_id IN (${items}) OR series_id IN (${items}) OR library_id IN (${libraries})
          OR id IN (SELECT watch_id FROM stat_watch_sessions WHERE session_id IN (${sessions}))`,
      )
      .execute();
    const watches = inList(watchRows.map((row) => row.id));

    const counts = {} as DemoCleanupCounts;
    const apply = async (table: DemoCleanupTable, where: RawBuilder<boolean>): Promise<number> => {
      if (mode === 'count') {
        const row = await db.selectFrom(table).select(sql<number>`COUNT(*)`.as('n')).where(where).executeTakeFirstOrThrow();
        return Number(row.n);
      }
      const result = await db.deleteFrom(table).where(where).executeTakeFirst();
      return Number(result.numDeletedRows);
    };

    counts.stat_watch_sessions = await apply('stat_watch_sessions', sql<boolean>`watch_id IN (${watches}) OR session_id IN (${sessions})`);
    counts.stat_watches = await apply('stat_watches', sql<boolean>`id IN (${watches})`);
    counts.playback_events = await apply(
      'playback_events',
      sql<boolean>`session_id IN (${sessions}) OR user_id IN (${users}) OR item_id IN (${items}) OR device_id IN (${devices})`,
    );
    counts.playback_sessions = await apply('playback_sessions', sql<boolean>`id IN (${sessions})`);
    counts.devices = await apply('devices', sql<boolean>`id IN (${devices})`);
    counts.media_files = await apply('media_files', sql<boolean>`item_id IN (${items})`);
    if (mode === 'count') {
      counts.media_items = await apply('media_items', sql<boolean>`id IN (${items})`);
    } else {
      // Épisodes, puis saisons, puis le reste : les médias se référencent entre eux (série, saison).
      counts.media_items = 0;
      for (const step of [sql<boolean>`type = 'Episode'`, sql<boolean>`type = 'Season'`, sql<boolean>`1 = 1`]) {
        counts.media_items += await apply('media_items', sql<boolean>`id IN (${items}) AND ${step}`);
      }
    }
    counts.auth_sessions = await apply('auth_sessions', sql<boolean>`user_id IN (${users})`);
    counts.users = await apply('users', sql<boolean>`id IN (${users})`);
    counts.libraries = await apply('libraries', sql<boolean>`id IN (${libraries})`);
    return counts;
  }
}
