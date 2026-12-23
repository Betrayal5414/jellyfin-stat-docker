import type {
  DeleteHistorySessionsResponse,
  HideHistorySessionsResponse,
  HistoryDetailResponse,
  HistoryFiltersResponse,
  HistoryListResponse,
  HistoryWatchListResponse,
  PlaybackEventDto,
  PlaybackSessionDto,
  TranscodingDto,
  UpdateHistorySessionResponse,
} from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { PlaybackEventRepository, StoredPlaybackEvent } from '../../repositories/playback-event.repository.js';
import type { PlaybackSessionRepository, SessionListQuery, SessionSummary } from '../../repositories/playback-session.repository.js';
import { addDays, isValidLocalDate, zonedTimeToUtc } from '../../services/stats/local-time.js';
import { parseStoredTranscoding } from '../../services/sessions/transcoding.js';
import type { StatsSettingsService } from '../../services/stats/stats-settings.js';
import type { StatsUpdater } from '../../services/stats/stats-updater.js';
import type { Logger } from '../../lib/logger.js';
import { HttpError } from '../http-error.js';

const jellyfinId = z.string().regex(/^[0-9a-f]{32}$/, 'identifiant Jellyfin attendu (32 caractères hexadécimaux)');
const localDate = z.string().refine(isValidLocalDate, 'date locale attendue au format AAAA-MM-JJ');
/** Un ou plusieurs utilisateurs : `userId` répété dans l'adresse (`?userId=a&userId=b`), doublons retirés. */
const userIds = z
  .union([jellyfinId, z.array(jellyfinId).min(1).max(100)])
  .transform((value) => [...new Set(Array.isArray(value) ? value : [value])]);

const listQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
    sort: z.enum(['startedAt', 'playDuration', 'user', 'item']).default('startedAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
    q: z.string().trim().min(1).max(100).optional(),
    media: z.string().trim().min(1).max(100).optional(),
    userId: userIds.optional(),
    itemId: jellyfinId.optional(),
    libraryId: jellyfinId.optional(),
    mediaType: z.enum(['Movie', 'Episode']).optional(),
    state: z.enum(['active', 'paused', 'ended', 'interrupted']).optional(),
    client: z.string().min(1).max(255).optional(),
    playMethod: z.string().min(1).max(32).optional(),
    from: localDate.optional(),
    to: localDate.optional(),
    since: z.iso.datetime({ offset: true, error: 'instant ISO 8601 attendu (ex. 2026-11-22T20:00:00Z)' }).optional(),
    includeShort: z.enum(['true', 'false']).default('true'),
    hidden: z.enum(['exclude', 'include', 'only']).default('exclude'),
  })
  .refine((value) => value.from === undefined || value.to === undefined || value.from <= value.to, {
    message: '« from » doit précéder « to »',
    path: ['from'],
  });

const idSchema = z.coerce.number().int().positive();
const updateSchema = z.object({ hidden: z.boolean() }).strict();
/** Lot de sessions : 1 à 500 identifiants, doublons retirés. */
const idsSchema = z
  .array(z.number().int().positive())
  .min(1)
  .max(500)
  .transform((ids) => [...new Set(ids)]);
const hideManySchema = z.object({ ids: idsSchema, hidden: z.boolean() }).strict();
const deleteManySchema = z.object({ ids: idsSchema }).strict();

/**
 * Détail du transcodage d'une lecture convertie (`Transcode`) ou remuxée (`DirectStream`). Ignoré
 * en lecture directe : Jellystat a parfois gardé le détail d'un transcodage abandonné en cours de route.
 */
function sessionTranscoding(session: SessionSummary): TranscodingDto | null {
  if (session.playMethod !== 'Transcode' && session.playMethod !== 'DirectStream') return null;
  return parseStoredTranscoding(session.transcodeInfo);
}

export function toSessionDto(session: SessionSummary): PlaybackSessionDto {
  return {
    id: session.id,
    source: session.source,
    state: session.state,
    endReason: session.endReason,
    user: session.user,
    item: session.item,
    series: session.series,
    seasonId: session.seasonId,
    libraryId: session.libraryId,
    device: session.device,
    client: session.client,
    playMethod: session.playMethod,
    transcoding: sessionTranscoding(session),
    startedAt: session.startedAt.toISOString(),
    endedAt: session.endedAt?.toISOString() ?? null,
    lastEventAt: session.lastEventAt.toISOString(),
    playDurationMs: session.playDurationMs,
    pauseDurationMs: session.pauseDurationMs,
    startPositionTicks: session.startPositionTicks,
    endPositionTicks: session.endPositionTicks,
    maxPositionTicks: session.maxPositionTicks,
    runtimeTicks: session.runtimeTicks,
    isEstimated: session.isEstimated,
    hasGap: session.hasGap,
    counted: session.counted,
    hiddenAt: session.hiddenAt?.toISOString() ?? null,
  };
}

export function toEventDto(event: StoredPlaybackEvent): PlaybackEventDto {
  return {
    id: event.id,
    type: event.type,
    source: event.source,
    occurredAt: event.occurredAt.toISOString(),
    receivedAt: event.receivedAt.toISOString(),
    sessionId: event.sessionId,
    jellyfinSessionId: event.jellyfinSessionId,
    userId: event.userId,
    itemId: event.itemId,
    deviceId: event.deviceId,
    positionTicks: event.positionTicks,
    isPaused: event.isPaused,
    playMethod: event.playMethod,
    payload: event.payload,
  };
}

/**
 * Historique des sessions de lecture : toutes les sessions, même très courtes, avec recherche,
 * filtres, tri et pagination par page. Les dates `from` et `to` sont des jours locaux du fuseau
 * des statistiques, comme pour `/stats/*`.
 */
export class HistoryController {
  constructor(
    private readonly sessions: PlaybackSessionRepository,
    private readonly events: PlaybackEventRepository,
    private readonly statsSettings: StatsSettingsService,
    private readonly statsUpdater: StatsUpdater,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const { items, total } = await this.sessions.list(await this.listQuery(req));
    const body: HistoryListResponse = { items: items.map(toSessionDto), total };
    res.json(body);
  };

  /** Mêmes paramètres que `list`, une ligne par visionnage (reprises regroupées). */
  watches = async (req: Request, res: Response): Promise<void> => {
    const [query, settings] = await Promise.all([this.listQuery(req), this.statsSettings.get()]);
    const { items, total } = await this.sessions.listWatches({ ...query, watchDate: settings.watchDate });
    const body: HistoryWatchListResponse = {
      total,
      items: items.map((watch) => {
        const sessions = watch.sessions.map(toSessionDto);
        return {
          key: watch.key,
          watchId: watch.watchId,
          completed: watch.completed,
          completion: watch.completion,
          completionEstimated: watch.completionEstimated,
          startedAt: sessions[0]?.startedAt ?? '',
          watchedAt: watch.watchedAt.toISOString(),
          playDurationMs: sessions.reduce((sum, session) => sum + session.playDurationMs, 0),
          sessions,
        };
      }),
    };
    res.json(body);
  };

  /** Paramètres communs à `list` et `watches` ; `from` et `to` sont des jours du fuseau des statistiques. */
  private async listQuery(req: Request): Promise<SessionListQuery> {
    const { from, to, since, q, media, includeShort, userId, ...query } = listQuerySchema.parse(req.query);
    // Le fuseau ne sert qu'à convertir `from` et `to` : sans eux, pas de lecture des paramètres.
    const timezone = from !== undefined || to !== undefined ? (await this.statsSettings.get()).timezone : 'UTC';
    const dayStart = from === undefined ? undefined : zonedTimeToUtc(from, 0, timezone);
    const sinceDate = since === undefined ? undefined : new Date(since);
    return {
      ...query,
      search: q,
      mediaSearch: media,
      userIds: userId,
      // `from` et `since` ensemble : la borne la plus tardive s'applique.
      startedFrom: dayStart && sinceDate ? new Date(Math.max(dayStart.getTime(), sinceDate.getTime())) : (dayStart ?? sinceDate),
      startedBefore: to === undefined ? undefined : zonedTimeToUtc(addDays(to, 1), 0, timezone),
      includeShort: includeShort === 'true',
    };
  }

  filters = async (_req: Request, res: Response): Promise<void> => {
    const body: HistoryFiltersResponse = await this.sessions.filterValues();
    res.json(body);
  };

  detail = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const session = await this.sessions.findById(id);
    if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session introuvable.');
    const events = await this.events.list({ limit: 1000, sessionId: id });
    // Ordre chronologique : un événement rattrapé plus tard (journal d'activité) se range à son heure,
    // pas à la fin ; à heure égale, dans l'ordre d'enregistrement.
    const chronological = events.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id - b.id);
    const body: HistoryDetailResponse = { session: toSessionDto(session), events: chronological.map(toEventDto) };
    res.json(body);
  };

  /**
   * Masque une lecture ou la rend visible. Les visionnages de son couple utilisateur × média sont
   * recalculés aussitôt (les autres ne bougent pas) ; rien n'est supprimé.
   */
  update = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const { hidden } = updateSchema.parse(req.body ?? {});
    const pair = await this.sessions.setHidden(id, hidden ? this.now() : null);
    if (!pair) throw new HttpError(404, 'NOT_FOUND', 'Session introuvable.');
    await this.statsUpdater.refreshPairs([pair]);
    this.logger.info({ sessionId: id, hidden }, hidden ? 'lecture masquée' : 'lecture rendue visible');
    const session = await this.sessions.findById(id);
    if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session introuvable.');
    const body: UpdateHistorySessionResponse = { session: toSessionDto(session) };
    res.json(body);
  };

  /** Masque plusieurs lectures ou les rend visibles ; seuls leurs couples utilisateur × média sont recalculés. */
  hideMany = async (req: Request, res: Response): Promise<void> => {
    const { ids, hidden } = hideManySchema.parse(req.body ?? {});
    const { found, pairs } = await this.sessions.setHiddenMany(ids, hidden ? this.now() : null);
    if (pairs.length > 0) await this.statsUpdater.refreshPairs(pairs);
    this.logger.info({ count: found, hidden }, hidden ? 'lectures masquées' : 'lectures rendues visibles');
    const body: HideHistorySessionsResponse = { updated: found };
    res.json(body);
  };

  /**
   * Supprime définitivement une lecture terminée, ses événements et ses liens statistiques. Les
   * visionnages de son couple utilisateur × média sont recalculés. 409 si la lecture est en cours.
   */
  remove = async (req: Request, res: Response): Promise<void> => {
    const id = idSchema.parse(req.params['id']);
    const session = await this.sessions.findById(id);
    if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session introuvable.');
    const { deleted, pairs } = await this.sessions.deleteMany([id]);
    if (deleted.length === 0) throw new HttpError(409, 'CONFLICT', 'Lecture en cours : elle pourra être supprimée une fois terminée.');
    await this.statsUpdater.refreshPairs(pairs);
    this.logger.info({ sessionId: id }, 'lecture supprimée');
    res.status(204).end();
  };

  /** Supprime définitivement plusieurs lectures ; celles en cours et les identifiants inconnus sont ignorés. */
  removeMany = async (req: Request, res: Response): Promise<void> => {
    const { ids } = deleteManySchema.parse(req.body ?? {});
    const { deleted, pairs } = await this.sessions.deleteMany(ids);
    if (pairs.length > 0) await this.statsUpdater.refreshPairs(pairs);
    this.logger.info({ count: deleted.length, skipped: ids.length - deleted.length }, 'lectures supprimées');
    const body: DeleteHistorySessionsResponse = { deleted: deleted.length, skipped: ids.length - deleted.length };
    res.json(body);
  };
}
