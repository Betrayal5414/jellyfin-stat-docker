import type { MergeItemResponse, RecentlyAddedResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { MediaQueryRepository } from '../../repositories/media-query.repository.js';
import type { ItemDetailService } from '../../services/catalog/item-detail.js';
import { MergeError, type MediaMergeService } from '../../services/catalog/media-merge.js';
import type { UnwatchedMediaService } from '../../services/catalog/unwatched-media.js';
import type { StatsUpdater } from '../../services/stats/stats-updater.js';
import { isValidLocalDate } from '../../services/stats/local-time.js';
import type { StatsQueryService } from '../../services/stats/stats-query.service.js';
import { HttpError } from '../http-error.js';

const jellyfinId = z.string().regex(/^[0-9a-f]{32}$/, 'Jellyfin identifier expected (32 hexadecimal characters)');
const localDate = z.string().refine(isValidLocalDate, 'local date expected as YYYY-MM-DD');
const SORTS = ['title', 'plays', 'duration', 'added', 'year', 'lastWatched'] as const;

/** Catalogue : type, recherche, bibliothèque, médias supprimés, tri, page et période des chiffres. */
const catalogSchema = z
  .object({
    type: z.enum(['Movie', 'Series']),
    q: z.string().trim().max(100).optional(),
    libraryId: jellyfinId.optional(),
    includeDeleted: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
    sort: z.enum(SORTS).default('title'),
    order: z.enum(['asc', 'desc']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(24),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    from: localDate.optional(),
    to: localDate.optional(),
    since: z.iso.datetime({ offset: true, error: 'ISO 8601 instant expected (e.g. 2026-11-22T20:00:00Z)' }).optional(),
  })
  .refine((value) => value.from === undefined || value.to === undefined || value.from <= value.to, { message: '“from” must come before “to”', path: ['from'] });

/** Médias non regardés : durée sans visionnage (0 : jamais regardé), ancienneté de l'ajout, tri et page. */
const unwatchedSchema = z.object({
  type: z.enum(['Movie', 'Series']).optional(),
  libraryId: jellyfinId.optional(),
  unwatchedMonths: z.coerce.number().int().min(0).max(120).default(0),
  addedMonths: z.coerce.number().int().min(0).max(120).default(0),
  sort: z.enum(['title', 'added', 'lastWatched', 'size']).default('size'),
  order: z.enum(['asc', 'desc']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

const mergeSchema = z.object({ targetId: jellyfinId });

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(12),
  type: z.enum(['Movie', 'Episode']).optional(),
  libraryId: z.string().regex(/^[0-9a-f]{32}$/, 'Jellyfin identifier expected (32 hexadecimal characters)').optional(),
});

/** Étiquette de l'affiche principale, lue dans les étiquettes d'images enregistrées (JSON). */
export function primaryTag(imageTags: string | null): string | null {
  if (imageTags === null) return null;
  try {
    const tags = JSON.parse(imageTags) as unknown;
    return typeof tags === 'object' && tags !== null && 'Primary' in tags && typeof tags.Primary === 'string' ? tags.Primary : null;
  } catch {
    return null;
  }
}

/** Médias du catalogue : liste, fiche, épisodes d'une série, ajouts récents. */
export class ItemsController {
  constructor(
    private readonly media: MediaQueryRepository,
    private readonly stats: StatsQueryService,
    private readonly details: ItemDetailService,
    private readonly mediaMerge: MediaMergeService,
    private readonly statsUpdater: StatsUpdater,
    private readonly unwatchedMedia: UnwatchedMediaService,
  ) {}

  /** `GET /items` : films ou séries du catalogue, avec leurs chiffres sur la période. */
  catalog = async (req: Request, res: Response): Promise<void> => {
    const query = catalogSchema.parse(req.query);
    res.json(
      await this.stats.catalog({
        type: query.type,
        includeDeleted: query.includeDeleted,
        sort: query.sort,
        order: query.order ?? (query.sort === 'title' ? 'asc' : 'desc'),
        limit: query.limit,
        offset: query.offset,
        ...(query.q ? { search: query.q } : {}),
        ...(query.libraryId ? { libraryId: query.libraryId } : {}),
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.since ? { since: query.since } : {}),
      }),
    );
  };

  /** `GET /items/unwatched` : films et séries que personne ne regarde, avec la place occupée. */
  unwatched = async (req: Request, res: Response): Promise<void> => {
    const { type, libraryId, order, ...query } = unwatchedSchema.parse(req.query);
    res.json(
      await this.unwatchedMedia.list({
        ...query,
        order: order ?? (query.sort === 'size' ? 'desc' : 'asc'),
        ...(type ? { type } : {}),
        ...(libraryId ? { libraryId } : {}),
      }),
    );
  };

  /** `GET /items/:id` : fiche d'un média. */
  detail = async (req: Request, res: Response): Promise<void> => {
    const body = await this.details.detail(jellyfinId.parse(req.params['id']));
    if (!body) throw new HttpError(404, 'NOT_FOUND', 'items.notFound');
    res.json(body);
  };

  /** `GET /items/:id/episodes` : saisons, épisodes et progression des utilisateurs d'une série. */
  episodes = async (req: Request, res: Response): Promise<void> => {
    const body = await this.stats.seriesEpisodes(jellyfinId.parse(req.params['id']));
    if (!body) throw new HttpError(404, 'NOT_FOUND', 'items.seriesNotFound');
    res.json(body);
  };

  /**
   * `POST /items/:id/merge` : rattache une série ou un film supprimé de Jellyfin à la fiche active
   * qui le remplace ; ses lectures y sont déplacées et les statistiques recalculées aussitôt.
   */
  merge = async (req: Request, res: Response): Promise<void> => {
    const sourceId = jellyfinId.parse(req.params['id']);
    const { targetId } = mergeSchema.parse(req.body ?? {});
    try {
      const result = await this.mediaMerge.merge(sourceId, targetId);
      await this.statsUpdater.refreshPending();
      const body: MergeItemResponse = result;
      res.json(body);
    } catch (error) {
      if (error instanceof MergeError) {
        throw error.code === 'SOURCE_NOT_FOUND' ? new HttpError(404, 'NOT_FOUND', error.key) : new HttpError(409, 'CONFLICT', error.key);
      }
      throw error;
    }
  };

  recentlyAdded = async (req: Request, res: Response): Promise<void> => {
    const query = querySchema.parse(req.query);
    const rows = await this.media.recentlyAdded({
      limit: query.limit,
      ...(query.type ? { type: query.type } : {}),
      ...(query.libraryId ? { libraryId: query.libraryId } : {}),
    });
    const body: RecentlyAddedResponse = {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        type: row.type,
        indexNumber: row.indexNumber,
        parentIndexNumber: row.parentIndexNumber,
        productionYear: row.productionYear,
        dateCreated: row.dateCreated.toISOString(),
        libraryId: row.libraryId,
        primaryImageTag: primaryTag(row.imageTags),
        primaryBlurhash: row.primaryBlurhash,
        series: row.series
          ? { id: row.series.id, name: row.series.name, primaryImageTag: primaryTag(row.series.imageTags), primaryBlurhash: row.series.primaryBlurhash }
          : null,
      })),
    };
    res.json(body);
  };
}
