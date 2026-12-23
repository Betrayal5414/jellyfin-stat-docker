import { sql, type Transaction } from 'kysely';
import type { Db } from '../db/database.js';
import type { Database } from '../db/schema.js';
import { NEXT_EPISODE_WINDOW_MINUTES, type ComputedWatch, type StatsSession } from '../services/stats/watch-builder.js';

/** Couple utilisateur × média : l'unité de recalcul incrémental des visionnages. */
export interface WatchPair {
  userId: string;
  itemId: string;
}

/**
 * Écriture de `stat_watches` (données dérivées, entièrement reconstructibles).
 * Sessions retenues : terminées (`ended` ou `interrupted`), non masquées, utilisateur non exclu,
 * bibliothèque suivie (ou inconnue). Exception : une lecture importée de Jellystat dont la
 * bibliothèque est inconnue (média que Jellystat ne connaissait plus) n'est comptée nulle part ;
 * elle reste dans l'historique. Une lecture en direct sans bibliothèque est gardée : la
 * synchronisation du catalogue la rattache ensuite. Les sessions et les événements ne sont
 * jamais modifiés ici.
 */
export class StatWatchRepository {
  constructor(private readonly db: Db) {}

  private eligibleSessions(db: Db | Transaction<Database>) {
    return db
      .selectFrom('playback_sessions as s')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .innerJoin('media_items as mi', 'mi.id', 's.item_id')
      .leftJoin('libraries as lib', (join) => join.on(sql<boolean>`lib.id = COALESCE(s.library_id, mi.library_id)`))
      .where('s.state', 'in', ['ended', 'interrupted'])
      .where('s.hidden_at', 'is', null)
      .where('u.excluded_from_stats', '=', 0)
      .where((eb) => eb.or([eb('lib.id', 'is', null), eb('lib.is_tracked', '=', 1)]))
      .where((eb) => eb.or([eb('s.source', '<>', 'jellystat_import'), eb('lib.id', 'is not', null)]));
  }

  /** Sessions retenues, toutes ou seulement celles des couples donnés. */
  async loadSessions(pairs?: readonly WatchPair[], db: Db | Transaction<Database> = this.db): Promise<StatsSession[]> {
    if (pairs !== undefined && pairs.length === 0) return [];
    let query = this.eligibleSessions(db).select([
      's.id',
      's.user_id',
      's.item_id',
      sql<string | null>`COALESCE(s.series_id, mi.series_id)`.as('series_id'),
      sql<string | null>`COALESCE(s.library_id, mi.library_id)`.as('library_id'),
      'mi.type as media_type',
      's.started_at',
      sql<Date>`COALESCE(s.ended_at, s.last_event_at)`.as('ended_at'),
      's.play_duration_ms',
      's.start_position_ticks',
      's.max_position_ticks',
      sql<number | null>`COALESCE(s.runtime_ticks, mi.runtime_ticks)`.as('runtime_ticks'),
      's.is_estimated',
      // Session estimée d'un épisode suivie aussitôt d'un autre épisode de la même série (même
      // utilisateur, lecture masquée comprise) : elle est allée au bout. Voir `resumeStartTicks`.
      sql<number>`CASE WHEN s.is_estimated = 1 AND COALESCE(s.series_id, mi.series_id) IS NOT NULL THEN EXISTS (
        SELECT 1 FROM playback_sessions AS n
        INNER JOIN media_items AS nmi ON nmi.id = n.item_id
        WHERE n.user_id = s.user_id
          AND n.item_id <> s.item_id
          AND COALESCE(n.series_id, nmi.series_id) = COALESCE(s.series_id, mi.series_id)
          AND n.started_at >= COALESCE(s.ended_at, s.last_event_at) - INTERVAL 30 SECOND
          AND n.started_at <= COALESCE(s.ended_at, s.last_event_at) + INTERVAL ${sql.lit(NEXT_EPISODE_WINDOW_MINUTES)} MINUTE
      ) ELSE 0 END`.as('followed_by_other_episode'),
    ]);
    if (pairs !== undefined) query = query.where(pairCondition(pairs, 's'));
    const rows = await query.execute();
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      itemId: row.item_id,
      seriesId: row.series_id,
      libraryId: row.library_id,
      mediaType: row.media_type,
      startedAt: row.started_at,
      endedAt: row.ended_at instanceof Date ? row.ended_at : new Date(row.ended_at),
      playDurationMs: Number(row.play_duration_ms),
      startPositionTicks: row.start_position_ticks === null ? null : Number(row.start_position_ticks),
      maxPositionTicks: row.max_position_ticks === null ? null : Number(row.max_position_ticks),
      runtimeTicks: row.runtime_ticks === null ? null : Number(row.runtime_ticks),
      isEstimated: row.is_estimated === 1,
      followedByOtherEpisode: Number(row.followed_by_other_episode) === 1,
    }));
  }

  /** Couples ayant au moins une session retenue qui n'appartient encore à aucun visionnage. */
  async findPendingPairs(limit: number): Promise<WatchPair[]> {
    const rows = await this.eligibleSessions(this.db)
      .leftJoin('stat_watch_sessions as l', 'l.session_id', 's.id')
      .where('l.session_id', 'is', null)
      .select(['s.user_id', 's.item_id'])
      .distinct()
      .limit(limit)
      .execute();
    return rows.map((row) => ({ userId: row.user_id, itemId: row.item_id }));
  }

  /** Nombre de sessions retenues pas encore rattachées à un visionnage. */
  async countPendingSessions(): Promise<number> {
    const row = await this.eligibleSessions(this.db)
      .leftJoin('stat_watch_sessions as l', 'l.session_id', 's.id')
      .where('l.session_id', 'is', null)
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  /** Nombre total de visionnages et nombre calculés avec une autre version des paramètres. */
  async countWatches(version: number): Promise<{ total: number; outdated: number }> {
    const row = await this.db
      .selectFrom('stat_watches')
      .select([
        (eb) => eb.fn.countAll<number>().as('total'),
        sql<number>`COALESCE(SUM(settings_version <> ${version}), 0)`.as('outdated'),
      ])
      .executeTakeFirstOrThrow();
    return { total: Number(row.total), outdated: Number(row.outdated) };
  }

  /**
   * Reconstruction complète, dans une seule transaction : les lecteurs voient l'ancien état jusqu'à
   * la validation, jamais une table à moitié remplie. `shouldStop` interrompt (annulation complète).
   */
  async replaceAll(compute: (sessions: StatsSession[]) => ComputedWatch[], version: number, shouldStop: () => boolean): Promise<ComputedWatch[]> {
    return this.db.transaction().execute(async (trx) => {
      const watches = compute(await this.loadSessions(undefined, trx));
      await trx.deleteFrom('stat_watch_sessions').execute();
      await trx.deleteFrom('stat_watches').execute();
      await insertWatches(trx, watches, version, shouldStop);
      return watches;
    });
  }

  /** Recalcule les visionnages des couples donnés (les autres ne sont pas touchés). */
  async replacePairs(pairs: readonly WatchPair[], compute: (sessions: StatsSession[]) => ComputedWatch[], version: number): Promise<ComputedWatch[]> {
    if (pairs.length === 0) return [];
    return this.db.transaction().execute(async (trx) => {
      const watches = compute(await this.loadSessions(pairs, trx));
      // Les liaisons disparaissent avec leur visionnage (ON DELETE CASCADE).
      await trx.deleteFrom('stat_watches').where(pairCondition(pairs)).execute();
      await insertWatches(trx, watches, version, () => false);
      return watches;
    });
  }
}

/** Condition « (utilisateur, média) parmi les couples donnés », sur la table ou l'alias indiqué. */
function pairCondition(pairs: readonly WatchPair[], alias?: string) {
  const prefix = alias ? `${alias}.` : '';
  const tuples = sql.join(pairs.map((pair) => sql`(${pair.userId}, ${pair.itemId})`));
  return sql<boolean>`(${sql.ref(`${prefix}user_id`)}, ${sql.ref(`${prefix}item_id`)}) IN (${tuples})`;
}

async function insertWatches(
  trx: Transaction<Database>,
  watches: readonly ComputedWatch[],
  version: number,
  shouldStop: () => boolean,
): Promise<void> {
  for (const [index, watch] of watches.entries()) {
    if (index % 200 === 0 && shouldStop()) throw new Error('reconstruction des statistiques interrompue');
    const result = await trx
      .insertInto('stat_watches')
      .values({
        user_id: watch.userId,
        item_id: watch.itemId,
        series_id: watch.seriesId,
        library_id: watch.libraryId,
        media_type: watch.mediaType,
        first_started_at: watch.firstStartedAt,
        last_ended_at: watch.lastEndedAt,
        watched_at: watch.watchedAt,
        session_count: watch.sessionIds.length,
        total_play_ms: watch.totalPlayMs,
        max_completion: watch.maxCompletion,
        completion_estimated: watch.completionEstimated ? 1 : 0,
        is_counted: watch.isCounted ? 1 : 0,
        is_completed: watch.isCompleted ? 1 : 0,
        local_date: watch.local.date,
        local_week: watch.local.week,
        local_month: watch.local.month,
        local_year: watch.local.year,
        local_hour: watch.local.hour,
        local_dow: watch.local.dow,
        settings_version: version,
      })
      .executeTakeFirstOrThrow();
    const watchId = Number(result.insertId);
    await trx
      .insertInto('stat_watch_sessions')
      .values(watch.sessionIds.map((sessionId) => ({ watch_id: watchId, session_id: sessionId })))
      .execute();
  }
}
