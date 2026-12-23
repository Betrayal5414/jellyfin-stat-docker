import { sql, type Insertable, type Updateable } from 'kysely';
import type { Db } from '../db/database.js';
import type { MediaSource, PlaybackSessionsTable, SessionEndReason, SessionState } from '../db/schema.js';
import type { OpenSession } from '../services/sessions/session-accounting.js';

export type NewPlaybackSession = Insertable<PlaybackSessionsTable>;
export type PlaybackSessionPatch = Updateable<PlaybackSessionsTable>;

export type SessionSort = 'startedAt' | 'playDuration' | 'user' | 'item';

/** Filtres de l'historique ; un champ absent ou `undefined` ne filtre pas. */
export interface SessionListQuery {
  limit: number;
  offset?: number | undefined;
  sort?: SessionSort | undefined;
  order?: 'asc' | 'desc' | undefined;
  /** Recherche dans le titre du média, le nom de la série et le nom de l'utilisateur. */
  search?: string | undefined;
  /** Recherche dans le titre du média et le nom de la série seulement. */
  mediaSearch?: string | undefined;
  /** Un ou plusieurs utilisateurs (liste vide ou absente : tous). */
  userIds?: string[] | undefined;
  /** Média, ou série ou saison qui le contient. */
  itemId?: string | undefined;
  /** Bibliothèque de la session, ou à défaut celle du média (même règle que les statistiques). */
  libraryId?: string | undefined;
  mediaType?: 'Movie' | 'Episode' | undefined;
  state?: SessionState | undefined;
  client?: string | undefined;
  playMethod?: string | undefined;
  /** Début de la session dans [startedFrom, startedBefore[. */
  startedFrom?: Date | undefined;
  startedBefore?: Date | undefined;
  /** Faux : sans les lectures courtes (visionnage non compté dans les statistiques). */
  includeShort?: boolean | undefined;
  /** Lectures masquées : exclues (par défaut), incluses, ou seules. */
  hidden?: HiddenFilter | undefined;
  /**
   * Visionnages (`listWatches`) : date de référence pour le tri `startedAt` et `watchedAt`, début de la
   * première lecture affichée (par défaut) ou fin de la dernière (réglage `watchDate` des statistiques).
   */
  watchDate?: 'start' | 'end' | undefined;
}

export type HiddenFilter = 'exclude' | 'include' | 'only';

/** Couple utilisateur × média d'une session : l'unité de recalcul des visionnages. */
export interface SessionPair {
  userId: string;
  itemId: string;
}

/** Couples distincts des sessions données. */
function distinctPairs(rows: readonly { user_id: string; item_id: string }[]): SessionPair[] {
  const pairs = new Map<string, SessionPair>();
  for (const row of rows) pairs.set(`${row.user_id}|${row.item_id}`, { userId: row.user_id, itemId: row.item_id });
  return [...pairs.values()];
}

export interface SessionFilterValues {
  users: { id: string; name: string; primaryImageTag: string | null }[];
  clients: string[];
  playMethods: string[];
}

export interface SessionSummary {
  id: number;
  uid: string;
  source: MediaSource;
  state: SessionState;
  endReason: SessionEndReason | null;
  jellyfinSessionId: string | null;
  user: { id: string; name: string; primaryImageTag: string | null };
  /** `deleted` : média archivé (supprimé de Jellyfin) ou fiche minimale (connue seulement par l'historique). */
  item: { id: string; name: string; type: string; indexNumber: number | null; parentIndexNumber: number | null; deleted: boolean };
  series: { id: string; name: string } | null;
  seasonId: string | null;
  libraryId: string | null;
  device: { id: string; name: string | null } | null;
  client: string | null;
  playMethod: string | null;
  /** `TranscodingInfo` de Jellyfin (texte JSON), dernière valeur reçue ; `null` si absent. */
  transcodeInfo: string | null;
  startedAt: Date;
  endedAt: Date | null;
  lastEventAt: Date;
  playDurationMs: number;
  pauseDurationMs: number;
  startPositionTicks: number | null;
  endPositionTicks: number | null;
  maxPositionTicks: number | null;
  runtimeTicks: number | null;
  isEstimated: boolean;
  hasGap: boolean;
  /** Visionnage compté dans les statistiques ; `null` si la session n'est rattachée à aucun visionnage. */
  counted: boolean | null;
  /** Date du masquage par l'administrateur ; `null` si la lecture est visible. */
  hiddenAt: Date | null;
}

/** Appareil déjà vu pour un utilisateur (rattrapage : retrouver l'appareil cité par le journal). */
export interface KnownDevice {
  id: string;
  name: string;
  client: string | null;
}

/** Visionnage de l'historique et ses lectures retenues par les filtres, de la plus ancienne à la plus récente. */
export interface WatchSummary {
  /** `w<id du visionnage>`, ou `s<id de la session>` pour une session rattachée à aucun visionnage. */
  key: string;
  watchId: number | null;
  /** Date de référence : début de la première lecture affichée, ou fin de la dernière (`watchDate`). */
  watchedAt: Date;
  /** Visionnage terminé (règle des statistiques) ; `null` sans visionnage calculé. */
  completed: boolean | null;
  /** Part vue du visionnage (0 à 1) ; `null` sans visionnage calculé ou sans durée connue. */
  completion: number | null;
  /** `completion` vient du temps joué (lectures sans position : import, rattrapage). */
  completionEstimated: boolean;
  sessions: SessionSummary[];
}

/** Clé de regroupement d'une session (voir `WatchSummary.key`). */
const watchKey = sql<string>`IF(sws.watch_id IS NULL, CONCAT('s', ps.id), CONCAT('w', sws.watch_id))`;

/** Champs « comptables » d'une session ouverte, prêts à être écrits. */
export function accountingPatch(session: OpenSession): PlaybackSessionPatch {
  return {
    state: session.state,
    last_event_at: session.lastEventAt,
    play_duration_ms: Math.round(session.playDurationMs),
    pause_duration_ms: Math.round(session.pauseDurationMs),
    start_position_ticks: session.startPositionTicks,
    end_position_ticks: session.endPositionTicks,
    max_position_ticks: session.maxPositionTicks,
    play_method: session.playMethod,
    has_gap: session.hasGap ? 1 : 0,
  };
}

/** Sessions de lecture reconstituées (table playback_sessions). */
export class PlaybackSessionRepository {
  constructor(private readonly db: Db) {}

  async insert(session: NewPlaybackSession): Promise<number> {
    const result = await this.db.insertInto('playback_sessions').values(session).executeTakeFirstOrThrow();
    return Number(result.insertId);
  }

  async update(id: number, patch: PlaybackSessionPatch): Promise<void> {
    await this.db.updateTable('playback_sessions').set(patch).where('id', '=', id).execute();
  }

  async linkEvent(eventId: number, sessionId: number): Promise<void> {
    await this.db.updateTable('playback_events').set({ session_id: sessionId }).where('id', '=', eventId).execute();
  }

  /**
   * Session du même utilisateur sur le même média dont la période recouvre [from, to]
   * (fin = date de fin, ou dernier événement pour une session encore ouverte).
   */
  async findOverlapping(userId: string, itemId: string, from: Date, to: Date, excludeSource?: MediaSource): Promise<number | null> {
    let query = this.db
      .selectFrom('playback_sessions')
      .select('id')
      .where('user_id', '=', userId)
      .where('item_id', '=', itemId)
      .where('started_at', '<=', to)
      .where((eb) => eb(eb.fn.coalesce('ended_at', 'last_event_at'), '>=', from))
      .orderBy('started_at');
    if (excludeSource) query = query.where('source', '!=', excludeSource);
    const row = await query.executeTakeFirst();
    return row?.id ?? null;
  }

  /**
   * Sessions qui couvrent une lecture du journal d'activité [start, end], période élargie de
   * `toleranceMs` de chaque côté : celle dont le début est le plus proche du démarrage, pour y
   * rattacher le démarrage, et celle dont la fin est la plus proche de l'arrêt, pour l'arrêt.
   * `null` si aucune ne la couvre.
   *
   * Plusieurs sessions peuvent couvrir la même lecture : deux lectures enchaînées à quelques
   * secondes (reprise de Wholphin, 19/12/2026), ou une lecture que le suivi en direct a vue en
   * plusieurs morceaux. Retenir la plus ancienne rattachait une lecture à la mauvaise session.
   */
  async findCovering(
    userId: string,
    itemId: string,
    start: Date,
    end: Date,
    toleranceMs: number,
  ): Promise<{ atStart: number; atEnd: number } | null> {
    const rows = await this.db
      .selectFrom('playback_sessions')
      .select(['id', 'started_at', sql<Date>`COALESCE(ended_at, last_event_at)`.as('ended_at')])
      .where('user_id', '=', userId)
      .where('item_id', '=', itemId)
      .where('started_at', '<=', new Date(end.getTime() + toleranceMs))
      .where((eb) => eb(eb.fn.coalesce('ended_at', 'last_event_at'), '>=', new Date(start.getTime() - toleranceMs)))
      .orderBy('started_at')
      .orderBy('id')
      .execute();
    if (rows.length === 0) return null;
    const nearest = (distance: (row: (typeof rows)[number]) => number) =>
      rows.reduce((best, row) => (distance(row) < distance(best) ? row : best)).id;
    return {
      atStart: nearest((row) => Math.abs(row.started_at.getTime() - start.getTime())),
      atEnd: nearest((row) => Math.abs(new Date(row.ended_at).getTime() - end.getTime())),
    };
  }

  /**
   * Appareils nommés déjà utilisés par un utilisateur (d'après ses lectures), du plus récemment
   * utilisé au plus ancien.
   */
  async knownDevices(userId: string): Promise<KnownDevice[]> {
    const rows = await this.db
      .selectFrom('playback_sessions as ps')
      .innerJoin('devices as d', 'd.id', 'ps.device_id')
      .select(['d.id', 'd.name', 'd.client'])
      .select((eb) => eb.fn.max('ps.started_at').as('last_used_at'))
      .where('ps.user_id', '=', userId)
      .where('d.name', 'is not', null)
      .groupBy(['d.id', 'd.name', 'd.client'])
      .orderBy('last_used_at', 'desc')
      .execute();
    return rows.map((row) => ({ id: row.id, name: row.name ?? '', client: row.client }));
  }

  /** Sessions restées ouvertes (en lecture ou en pause), par exemple avant un redémarrage du backend. */
  async findOpen(): Promise<OpenSession[]> {
    const rows = await this.db
      .selectFrom('playback_sessions')
      .selectAll()
      .where('state', 'in', ['active', 'paused'])
      .where('jellyfin_session_id', 'is not', null)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      jellyfinSessionId: row.jellyfin_session_id ?? '',
      itemId: row.item_id,
      startedAt: row.started_at,
      state: row.state === 'paused' ? 'paused' : 'active',
      lastEventAt: row.last_event_at,
      playDurationMs: row.play_duration_ms,
      pauseDurationMs: row.pause_duration_ms,
      startPositionTicks: row.start_position_ticks,
      endPositionTicks: row.end_position_ticks,
      maxPositionTicks: row.max_position_ticks,
      playMethod: row.play_method,
      hasGap: row.has_gap === 1,
    }));
  }

  /** Une page de sessions et le nombre total de sessions correspondant aux filtres. */
  async list(query: SessionListQuery): Promise<{ items: SessionSummary[]; total: number }> {
    const filtered = applyFilters(summaryQuery(this.db), query);
    const direction = query.order ?? 'desc';
    let page = filtered.limit(query.limit).offset(query.offset ?? 0);
    switch (query.sort ?? 'startedAt') {
      case 'playDuration':
        page = page.orderBy('ps.play_duration_ms', direction);
        break;
      case 'user':
        page = page.orderBy('u.name', direction);
        break;
      case 'item':
        page = page
          .orderBy(sql`COALESCE(series.name, mi.name)`, direction)
          .orderBy('mi.parent_index_number', direction)
          .orderBy('mi.index_number', direction);
        break;
      case 'startedAt':
        break;
    }
    // Ordre stable entre les pages : du plus récent au plus ancien à valeur égale.
    page = page.orderBy('ps.started_at', query.sort === 'startedAt' || query.sort === undefined ? direction : 'desc').orderBy('ps.id', 'desc');
    const [rows, count] = await Promise.all([
      page.execute(),
      filtered.clearSelect().select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toSummary), total: Number(count.total) };
  }

  /**
   * Une page de visionnages (sessions regroupées par `stat_watch_sessions`) et leur nombre total.
   * Les filtres portent sur chaque session : un visionnage ne montre que ses lectures retenues.
   * Tri sur le visionnage : première lecture, durée cumulée, utilisateur ou média.
   */
  async listWatches(query: SessionListQuery): Promise<{ items: WatchSummary[]; total: number }> {
    const filtered = applyFilters(summaryQuery(this.db), query);
    const direction = query.order ?? 'desc';
    const sort = query.sort ?? 'startedAt';
    let page = filtered.clearSelect().select(watchKey.as('watch_key')).groupBy(watchKey).limit(query.limit).offset(query.offset ?? 0);
    switch (sort) {
      case 'playDuration':
        page = page.orderBy(sql`SUM(ps.play_duration_ms)`, direction);
        break;
      case 'user':
        page = page.orderBy(sql`MIN(u.name)`, direction);
        break;
      case 'item':
        page = page
          .orderBy(sql`MIN(COALESCE(series.name, mi.name))`, direction)
          .orderBy(sql`MIN(mi.parent_index_number)`, direction)
          .orderBy(sql`MIN(mi.index_number)`, direction);
        break;
      case 'startedAt':
        break;
    }
    // Ordre stable entre les pages : du plus récent au plus ancien à valeur égale.
    // Date du visionnage : début de sa première lecture, ou fin de sa dernière (lecture en cours : dernier événement).
    const watchDate = query.watchDate === 'end' ? sql`MAX(COALESCE(ps.ended_at, ps.last_event_at))` : sql`MIN(ps.started_at)`;
    page = page.orderBy(watchDate, sort === 'startedAt' ? direction : 'desc').orderBy(sql`MAX(ps.id)`, 'desc');
    const [keys, count] = await Promise.all([
      page.execute(),
      filtered.clearSelect().select(sql<number>`COUNT(DISTINCT ${watchKey})`.as('total')).executeTakeFirstOrThrow(),
    ]);
    const total = Number(count.total);
    if (keys.length === 0) return { items: [], total };

    const rows = await applyFilters(summaryQuery(this.db), query)
      .select(watchKey.as('watch_key'))
      .where(
        watchKey,
        'in',
        keys.map((row) => row.watch_key),
      )
      .orderBy('ps.started_at')
      .orderBy('ps.id')
      .execute();
    const sessions = new Map<string, SessionSummary[]>();
    const watchValues = new Map<string, Pick<WatchSummary, 'completed' | 'completion' | 'completionEstimated'>>();
    for (const row of rows) {
      sessions.set(row.watch_key, [...(sessions.get(row.watch_key) ?? []), toSummary(row)]);
      watchValues.set(row.watch_key, {
        completed: row.watch_completed === null ? null : row.watch_completed === 1,
        // DECIMAL : renvoyé en texte par mysql2.
        completion: row.watch_completion === null ? null : Number(row.watch_completion),
        completionEstimated: row.watch_completion_estimated === 1,
      });
    }
    const watchedAt = (list: SessionSummary[]) =>
      query.watchDate === 'end'
        ? new Date(Math.max(...list.map((session) => (session.endedAt ?? session.lastEventAt).getTime())))
        : list[0]!.startedAt;
    const items = keys.flatMap(({ watch_key: key }) => {
      const list = sessions.get(key);
      if (!list?.length) return [];
      return [{
        key,
        watchId: key.startsWith('w') ? Number(key.slice(1)) : null,
        watchedAt: watchedAt(list),
        ...(watchValues.get(key) ?? { completed: null, completion: null, completionEstimated: false }),
        sessions: list,
      }];
    });
    return { items, total };
  }

  /**
   * Masque (`at`) ou rend visible (`null`) une session. Renvoie le couple utilisateur × média à
   * recalculer, ou `null` si la session n'existe pas. Les événements ne sont jamais modifiés.
   */
  async setHidden(id: number, at: Date | null): Promise<{ userId: string; itemId: string } | null> {
    const row = await this.db.selectFrom('playback_sessions').select(['user_id', 'item_id']).where('id', '=', id).executeTakeFirst();
    if (!row) return null;
    // Masquer une lecture déjà masquée conserve sa date d'origine.
    let update = this.db.updateTable('playback_sessions').set({ hidden_at: at }).where('id', '=', id);
    if (at !== null) update = update.where('hidden_at', 'is', null);
    await update.execute();
    return { userId: row.user_id, itemId: row.item_id };
  }

  /**
   * Masque (`at`) ou rend visibles (`null`) plusieurs sessions. Renvoie le nombre de sessions trouvées
   * et les couples utilisateur × média à recalculer. Les événements ne sont jamais modifiés.
   */
  async setHiddenMany(ids: readonly number[], at: Date | null): Promise<{ found: number; pairs: SessionPair[] }> {
    if (ids.length === 0) return { found: 0, pairs: [] };
    const rows = await this.db.selectFrom('playback_sessions').select(['id', 'user_id', 'item_id']).where('id', 'in', ids).execute();
    if (rows.length === 0) return { found: 0, pairs: [] };
    let update = this.db
      .updateTable('playback_sessions')
      .set({ hidden_at: at })
      .where(
        'id',
        'in',
        rows.map((row) => row.id),
      );
    // Masquer une lecture déjà masquée conserve sa date d'origine.
    if (at !== null) update = update.where('hidden_at', 'is', null);
    await update.execute();
    return { found: rows.length, pairs: distinctPairs(rows) };
  }

  /**
   * Supprime définitivement des sessions terminées, avec leurs événements et leurs liens vers les
   * visionnages (une seule transaction). Les sessions en cours ou en pause sont laissées : le suivi en
   * direct les tient encore. Renvoie les sessions supprimées et les couples à recalculer.
   */
  async deleteMany(ids: readonly number[]): Promise<{ deleted: number[]; pairs: SessionPair[] }> {
    if (ids.length === 0) return { deleted: [], pairs: [] };
    return this.db.transaction().execute(async (trx) => {
      const rows = await trx
        .selectFrom('playback_sessions')
        .select(['id', 'user_id', 'item_id'])
        .where('id', 'in', ids)
        .where('state', 'in', ['ended', 'interrupted'])
        .forUpdate()
        .execute();
      if (rows.length === 0) return { deleted: [], pairs: [] };
      const deleted = rows.map((row) => row.id);
      await trx.deleteFrom('stat_watch_sessions').where('session_id', 'in', deleted).execute();
      await trx.deleteFrom('playback_events').where('session_id', 'in', deleted).execute();
      await trx.deleteFrom('playback_sessions').where('id', 'in', deleted).execute();
      return { deleted, pairs: distinctPairs(rows) };
    });
  }

  async findById(id: number): Promise<SessionSummary | null> {
    const row = await summaryQuery(this.db).where('ps.id', '=', id).executeTakeFirst();
    return row ? toSummary(row) : null;
  }

  /** Valeurs présentes dans l'historique, pour proposer les filtres. */
  async filterValues(): Promise<SessionFilterValues> {
    const [users, clients, methods] = await Promise.all([
      this.db
        .selectFrom('users as u')
        .select(['u.id', 'u.name', 'u.primary_image_tag as primaryImageTag'])
        .where((eb) => eb.exists(eb.selectFrom('playback_sessions as ps').select('ps.id').whereRef('ps.user_id', '=', 'u.id')))
        .orderBy('u.name')
        .execute(),
      this.db.selectFrom('playback_sessions').select('client').distinct().where('client', 'is not', null).orderBy('client').execute(),
      this.db.selectFrom('playback_sessions').select('play_method').distinct().where('play_method', 'is not', null).orderBy('play_method').execute(),
    ]);
    return {
      users,
      clients: clients.map((row) => row.client ?? ''),
      playMethods: methods.map((row) => row.play_method ?? ''),
    };
  }
}

/** Session avec les noms de l'utilisateur, du média, de la série et de l'appareil, et son état statistique. */
function summaryQuery(db: Db) {
  return db
    .selectFrom('playback_sessions as ps')
    .innerJoin('users as u', 'u.id', 'ps.user_id')
    .innerJoin('media_items as mi', 'mi.id', 'ps.item_id')
    // Série et saison de la session, ou à défaut celles du média (session créée avant que le catalogue les connaisse).
    .leftJoin('media_items as series', (join) => join.on(sql<boolean>`series.id = COALESCE(ps.series_id, mi.series_id)`))
    .leftJoin('devices as d', 'd.id', 'ps.device_id')
    .leftJoin('stat_watch_sessions as sws', 'sws.session_id', 'ps.id')
    .leftJoin('stat_watches as sw', 'sw.id', 'sws.watch_id')
    .selectAll('ps')
    .select([
      'u.name as user_name',
      'u.primary_image_tag as user_image_tag',
      'mi.name as item_name',
      'mi.type as item_type',
      'mi.index_number as item_index_number',
      'mi.parent_index_number as item_parent_index_number',
      sql<number>`(mi.archived_at IS NOT NULL OR mi.is_placeholder = 1)`.as('item_deleted'),
      'series.id as resolved_series_id',
      'series.name as series_name',
      sql<string | null>`COALESCE(ps.season_id, mi.season_id)`.as('resolved_season_id'),
      'd.name as device_name',
      'sw.is_counted as watch_counted',
      'sw.is_completed as watch_completed',
      'sw.max_completion as watch_completion',
      'sw.completion_estimated as watch_completion_estimated',
    ]);
}

type SummaryQuery = ReturnType<typeof summaryQuery>;

/** Échappe les caractères spéciaux de LIKE (`\`, `%`, `_`). */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

function applyFilters(builder: SummaryQuery, query: SessionListQuery): SummaryQuery {
  let filtered = builder;
  if (query.search !== undefined) {
    const pattern = likePattern(query.search);
    filtered = filtered.where((eb) => eb.or([eb('mi.name', 'like', pattern), eb('series.name', 'like', pattern), eb('u.name', 'like', pattern)]));
  }
  if (query.mediaSearch !== undefined) {
    const pattern = likePattern(query.mediaSearch);
    filtered = filtered.where((eb) => eb.or([eb('mi.name', 'like', pattern), eb('series.name', 'like', pattern)]));
  }
  if (query.userIds !== undefined && query.userIds.length > 0) filtered = filtered.where('ps.user_id', 'in', query.userIds);
  if (query.itemId !== undefined) {
    const itemId = query.itemId;
    filtered = filtered.where((eb) =>
      eb.or([
        eb('ps.item_id', '=', itemId),
        eb(sql<string | null>`COALESCE(ps.series_id, mi.series_id)`, '=', itemId),
        eb(sql<string | null>`COALESCE(ps.season_id, mi.season_id)`, '=', itemId),
      ]),
    );
  }
  if (query.libraryId !== undefined) filtered = filtered.where(sql<string | null>`COALESCE(ps.library_id, mi.library_id)`, '=', query.libraryId);
  if (query.mediaType !== undefined) filtered = filtered.where('mi.type', '=', query.mediaType);
  if (query.state !== undefined) filtered = filtered.where('ps.state', '=', query.state);
  if (query.client !== undefined) filtered = filtered.where('ps.client', '=', query.client);
  if (query.playMethod !== undefined) filtered = filtered.where('ps.play_method', '=', query.playMethod);
  if (query.startedFrom !== undefined) filtered = filtered.where('ps.started_at', '>=', query.startedFrom);
  if (query.startedBefore !== undefined) filtered = filtered.where('ps.started_at', '<', query.startedBefore);
  switch (query.hidden ?? 'exclude') {
    case 'exclude':
      filtered = filtered.where('ps.hidden_at', 'is', null);
      break;
    case 'only':
      filtered = filtered.where('ps.hidden_at', 'is not', null);
      break;
    case 'include':
      break;
  }
  if (query.includeShort === false) filtered = filtered.where((eb) => eb.or([eb('sw.is_counted', 'is', null), eb('sw.is_counted', '=', 1)]));
  return filtered;
}

type SummaryRow = Awaited<ReturnType<ReturnType<typeof summaryQuery>['executeTakeFirstOrThrow']>>;

function toSummary(row: SummaryRow): SessionSummary {
  return {
    id: row.id,
    uid: row.uid,
    source: row.source,
    state: row.state,
    endReason: row.end_reason,
    jellyfinSessionId: row.jellyfin_session_id,
    user: { id: row.user_id, name: row.user_name, primaryImageTag: row.user_image_tag },
    item: {
      id: row.item_id,
      name: row.item_name,
      type: row.item_type,
      indexNumber: row.item_index_number,
      parentIndexNumber: row.item_parent_index_number,
      deleted: Number(row.item_deleted) === 1,
    },
    series: row.resolved_series_id ? { id: row.resolved_series_id, name: row.series_name ?? '' } : null,
    seasonId: row.resolved_season_id,
    libraryId: row.library_id,
    device: row.device_id ? { id: row.device_id, name: row.device_name } : null,
    client: row.client,
    playMethod: row.play_method,
    transcodeInfo: row.transcode_info,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    lastEventAt: row.last_event_at,
    playDurationMs: row.play_duration_ms,
    pauseDurationMs: row.pause_duration_ms,
    startPositionTicks: row.start_position_ticks,
    endPositionTicks: row.end_position_ticks,
    maxPositionTicks: row.max_position_ticks,
    runtimeTicks: row.runtime_ticks,
    isEstimated: row.is_estimated === 1,
    hasGap: row.has_gap === 1,
    counted: row.watch_counted === null ? null : row.watch_counted === 1,
    hiddenAt: row.hidden_at,
  };
}
