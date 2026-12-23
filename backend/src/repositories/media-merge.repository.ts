import { sql, type Expression, type SqlBool } from 'kysely';
import type { Db } from '../db/database.js';

/**
 * Rattachement de lectures à la fiche active qui remplace une ancienne fiche (migration 0013) :
 * - fiche archivée : média supprimé de Jellyfin puis recréé (nouveaux identifiants) ;
 * - fiche minimale (`is_placeholder`) : média connu seulement par l'import Jellystat, sous un
 *   ancien identifiant (01/12/2026).
 * Le choix des correspondances revient au service (`MediaMergeService`) ; ici : lectures des fiches
 * et application d'un plan de fusion, en une transaction :
 * - les lectures de chaque ancienne fiche passent sur la nouvelle (média, saison, série,
 *   bibliothèque) et l'ancienne fiche reçoit `replaced_by` ; les événements bruts ne changent pas ;
 * - les visionnages des couples utilisateur × média touchés (ancien et nouveau média) sont
 *   supprimés : leurs sessions redeviennent « en attente » et l'actualisation des statistiques les
 *   recalcule (aussitôt après une fusion, au plus tard dans la minute).
 */

export type MergeableType = 'Series' | 'Movie' | 'Episode';

export interface MergeItemRow {
  id: string;
  type: string;
  name: string;
  libraryId: string | null;
  /** Épisode ou saison : sa série. */
  seriesId: string | null;
  /** Épisode : sa saison. */
  seasonId: string | null;
  productionYear: number | null;
  imdbId: string | null;
  tmdbId: string | null;
  tvdbId: string | null;
  archived: boolean;
  placeholder: boolean;
  replacedBy: string | null;
}

export interface MergeResult {
  /** Lectures déplacées vers la nouvelle fiche. */
  movedSessions: number;
  /** Lectures restées sur l'ancienne fiche (épisodes sans équivalent). */
  unmatchedSessions: number;
}

/** Épisode d'une série, pour retrouver son équivalent. */
export interface EpisodeRow {
  id: string;
  name: string;
  seasonId: string | null;
  libraryId: string | null;
  /** Numéro de saison (celui de la saison, sinon celui noté sur l'épisode). */
  season: number | null;
  episode: number | null;
  premiereDate: Date | null;
  /** Début de sa première lecture (`null` : jamais lu). */
  firstPlayedAt: Date | null;
}

export interface SeasonRow {
  id: string;
  season: number | null;
}

/** Fiche minimale d'épisode qui a des lectures, avec le nom de sa série minimale. */
export interface PlaceholderEpisodeRow {
  id: string;
  name: string;
  seriesId: string | null;
  seriesName: string | null;
  seasonId: string | null;
  firstPlayedAt: Date;
}

/** Destination des lectures d'une ancienne fiche. */
export interface MergeDestination {
  id: string;
  seriesId: string | null;
  seasonId: string | null;
  libraryId: string | null;
}

export interface MergePlan {
  /** Fiche d'origine (série, film ou épisode) : `replaced_by` = `targetId`. */
  sourceId: string;
  targetId: string;
  /** Lectures à déplacer, par ancienne fiche (film ou épisode). */
  destinations: ReadonlyMap<string, MergeDestination>;
  /** Autres fiches remplacées sans lectures propres (saisons). */
  replacedItems?: ReadonlyMap<string, string>;
  /**
   * Série ou saison parente d'un épisode déplacé : `replaced_by` seulement si plus aucune lecture ne
   * s'y rattache (série minimale dont tous les épisodes sont retrouvés).
   */
  parents?: ReadonlyMap<string, string>;
}

const ITEM_COLUMNS = [
  'i.id', 'i.type', 'i.name', 'i.library_id', 'i.series_id', 'i.season_id', 'i.production_year', 'i.imdb_id', 'i.tmdb_id', 'i.tvdb_id',
  'i.archived_at', 'i.is_placeholder', 'i.replaced_by',
] as const;

function toMergeItem(row: {
  id: string;
  type: string;
  name: string;
  library_id: string | null;
  series_id: string | null;
  season_id: string | null;
  production_year: number | null;
  imdb_id: string | null;
  tmdb_id: string | null;
  tvdb_id: string | null;
  archived_at: Date | null;
  is_placeholder: number;
  replaced_by: string | null;
}): MergeItemRow {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    libraryId: row.library_id,
    seriesId: row.series_id,
    seasonId: row.season_id,
    productionYear: row.production_year,
    imdbId: row.imdb_id,
    tmdbId: row.tmdb_id,
    tvdbId: row.tvdb_id,
    archived: row.archived_at !== null,
    placeholder: row.is_placeholder === 1,
    replacedBy: row.replaced_by,
  };
}

const toDate = (value: Date | string | null) => (value === null ? null : value instanceof Date ? value : new Date(value));

export class MediaMergeRepository {
  constructor(private readonly db: Db) {}

  async findItem(id: string): Promise<MergeItemRow | null> {
    const row = await this.db.selectFrom('media_items as i').select(ITEM_COLUMNS).where('i.id', '=', id).executeTakeFirst();
    return row ? toMergeItem(row) : null;
  }

  /** Séries et films archivés, pas encore rattachés, qui ont encore des lectures. */
  async findOrphans(): Promise<MergeItemRow[]> {
    const rows = await this.db
      .selectFrom('media_items as i')
      .select(ITEM_COLUMNS)
      .where('i.type', 'in', ['Series', 'Movie'])
      .where('i.archived_at', 'is not', null)
      .where('i.replaced_by', 'is', null)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('playback_sessions as ps')
            .select('ps.id')
            .where((inner) => inner.or([inner('ps.item_id', '=', inner.ref('i.id')), inner('ps.series_id', '=', inner.ref('i.id'))])),
        ),
      )
      .orderBy('i.id')
      .execute();
    return rows.map(toMergeItem);
  }

  /** Films minimaux (import Jellystat), pas encore rattachés, qui ont des lectures. */
  async findPlaceholderMovies(): Promise<MergeItemRow[]> {
    const rows = await this.db
      .selectFrom('media_items as i')
      .select(ITEM_COLUMNS)
      .where('i.type', '=', 'Movie')
      .where('i.is_placeholder', '=', 1)
      .where('i.replaced_by', 'is', null)
      .where((eb) => eb.exists(eb.selectFrom('playback_sessions as ps').select('ps.id').where('ps.item_id', '=', eb.ref('i.id'))))
      .orderBy('i.id')
      .execute();
    return rows.map(toMergeItem);
  }

  /** Épisodes minimaux (import Jellystat), pas encore rattachés, qui ont des lectures. */
  async findPlaceholderEpisodes(): Promise<PlaceholderEpisodeRow[]> {
    const rows = await this.db
      .selectFrom('media_items as e')
      .innerJoin('playback_sessions as ps', 'ps.item_id', 'e.id')
      .leftJoin('media_items as s', 's.id', 'e.series_id')
      .select(['e.id', 'e.name', 'e.series_id', 's.name as series_name', 'e.season_id', (eb) => eb.fn.min('ps.started_at').as('first_played_at')])
      .where('e.type', '=', 'Episode')
      .where('e.is_placeholder', '=', 1)
      .where('e.replaced_by', 'is', null)
      .groupBy(['e.id', 'e.name', 'e.series_id', 's.name', 'e.season_id'])
      .orderBy('e.id')
      .execute();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      seriesId: row.series_id,
      seriesName: row.series_name,
      seasonId: row.season_id,
      firstPlayedAt: toDate(row.first_played_at as Date | string) ?? new Date(0),
    }));
  }

  /** Fiches actives (présentes dans Jellyfin, ni archivées ni minimales) d'un type, avec leur nom. */
  async findActive(type: 'Series' | 'Movie'): Promise<MergeItemRow[]> {
    const rows = await this.db
      .selectFrom('media_items as i')
      .select(ITEM_COLUMNS)
      .where('i.type', '=', type)
      .where('i.archived_at', 'is', null)
      .where('i.is_placeholder', '=', 0)
      .orderBy('i.id')
      .execute();
    return rows.map(toMergeItem);
  }

  /**
   * Fiches actives du même type susceptibles de remplacer `source` : un identifiant de métadonnées
   * en commun, ou même nom, même année et même bibliothèque. Le choix final revient au service.
   */
  async findReplacementCandidates(source: MergeItemRow): Promise<MergeItemRow[]> {
    const rows = await this.db
      .selectFrom('media_items as i')
      .select(ITEM_COLUMNS)
      .where('i.type', '=', source.type as MergeableType)
      .where('i.archived_at', 'is', null)
      .where('i.is_placeholder', '=', 0)
      .where('i.id', '!=', source.id)
      .where((eb) => {
        const conditions: Expression<SqlBool>[] = [];
        if (source.imdbId) conditions.push(eb('i.imdb_id', '=', source.imdbId));
        if (source.tmdbId) conditions.push(eb('i.tmdb_id', '=', source.tmdbId));
        if (source.tvdbId) conditions.push(eb('i.tvdb_id', '=', source.tvdbId));
        if (source.libraryId !== null && source.productionYear !== null) {
          conditions.push(
            eb.and([eb('i.library_id', '=', source.libraryId), eb('i.name', '=', source.name), eb('i.production_year', '=', source.productionYear)]),
          );
        }
        return conditions.length === 0 ? sql<SqlBool>`FALSE` : eb.or(conditions);
      })
      .orderBy('i.id')
      .execute();
    return rows.map(toMergeItem);
  }

  /** Épisodes d'une série : tous, ou seulement ceux présents dans Jellyfin. */
  async episodesOf(seriesId: string, activeOnly: boolean): Promise<EpisodeRow[]> {
    let query = this.db
      .selectFrom('media_items as e')
      .leftJoin('media_items as s', 's.id', 'e.season_id')
      .select([
        'e.id',
        'e.name',
        'e.season_id',
        'e.library_id',
        sql<number | null>`COALESCE(s.index_number, e.parent_index_number)`.as('season'),
        'e.index_number as episode',
        'e.premiere_date',
        sql<Date | string | null>`(SELECT MIN(ps.started_at) FROM playback_sessions AS ps WHERE ps.item_id = e.id)`.as('first_played_at'),
      ])
      .where('e.type', '=', 'Episode')
      .where('e.series_id', '=', seriesId);
    if (activeOnly) query = query.where('e.archived_at', 'is', null).where('e.is_placeholder', '=', 0);
    const rows = await query.orderBy('e.id').execute();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      seasonId: row.season_id,
      libraryId: row.library_id,
      season: row.season,
      episode: row.episode,
      premiereDate: toDate(row.premiere_date),
      firstPlayedAt: toDate(row.first_played_at),
    }));
  }

  /** Saisons d'une série : toutes, ou seulement celles présentes dans Jellyfin. */
  async seasonsOf(seriesId: string, activeOnly: boolean): Promise<SeasonRow[]> {
    let query = this.db.selectFrom('media_items').select(['id', 'index_number as season']).where('type', '=', 'Season').where('series_id', '=', seriesId);
    if (activeOnly) query = query.where('archived_at', 'is', null).where('is_placeholder', '=', 0);
    return query.orderBy('id').execute();
  }

  /** Applique un plan de fusion, en une transaction (voir l'en-tête du fichier). */
  async apply(plan: MergePlan): Promise<MergeResult> {
    return this.db.transaction().execute(async (trx) => {
      let movedSessions = 0;
      if (plan.destinations.size > 0) {
        const oldIds = [...plan.destinations.keys()];
        const touched = await trx.selectFrom('playback_sessions').select(['user_id', 'item_id']).distinct().where('item_id', 'in', oldIds).execute();
        const pairs = touched.flatMap((row) => [
          { userId: row.user_id, itemId: row.item_id },
          { userId: row.user_id, itemId: plan.destinations.get(row.item_id)?.id ?? row.item_id },
        ]);
        if (pairs.length > 0) {
          const tuples = sql.join(pairs.map((pair) => sql`(${pair.userId}, ${pair.itemId})`));
          // Les liaisons aux sessions disparaissent avec leur visionnage (ON DELETE CASCADE).
          await sql`DELETE FROM stat_watches WHERE (user_id, item_id) IN (${tuples})`.execute(trx);
        }
        for (const [oldId, destination] of plan.destinations) {
          const result = await trx
            .updateTable('playback_sessions')
            .set({
              item_id: destination.id,
              series_id: destination.seriesId,
              season_id: destination.seasonId,
              library_id: destination.libraryId === null ? sql<string | null>`library_id` : destination.libraryId,
            })
            .where('item_id', '=', oldId)
            .executeTakeFirst();
          movedSessions += Number(result.numUpdatedRows);
          await trx.updateTable('media_items').set({ replaced_by: destination.id }).where('id', '=', oldId).execute();
        }
      }
      for (const [oldId, newId] of plan.replacedItems ?? []) {
        await trx.updateTable('media_items').set({ replaced_by: newId }).where('id', '=', oldId).execute();
      }
      for (const [parentId, newId] of plan.parents ?? []) {
        const left = await trx
          .selectFrom('playback_sessions')
          .select(sql<number>`COUNT(*)`.as('n'))
          .where((eb) => eb.or([eb('item_id', '=', parentId), eb('series_id', '=', parentId), eb('season_id', '=', parentId)]))
          .executeTakeFirstOrThrow();
        if (Number(left.n) === 0) await trx.updateTable('media_items').set({ replaced_by: newId }).where('id', '=', parentId).where('replaced_by', 'is', null).execute();
      }
      await trx.updateTable('media_items').set({ replaced_by: plan.targetId }).where('id', '=', plan.sourceId).execute();

      const remaining = await trx
        .selectFrom('playback_sessions')
        .select(sql<number>`COUNT(*)`.as('n'))
        .where((eb) => eb.or([eb('item_id', '=', plan.sourceId), eb('series_id', '=', plan.sourceId)]))
        .executeTakeFirstOrThrow();
      return { movedSessions, unmatchedSessions: Number(remaining.n) };
    });
  }
}
