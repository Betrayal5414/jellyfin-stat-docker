import type { Request, Response } from 'express';
import { z } from 'zod';
import { isValidLocalDate } from '../../services/stats/local-time.js';
import { StatsRangeError, type StatsQueryService } from '../../services/stats/stats-query.service.js';
import { HttpError } from '../http-error.js';

const jellyfinId = z.string().regex(/^[0-9a-f]{32}$/, 'identifiant Jellyfin attendu (32 caractères hexadécimaux)');
const localDate = z.string().refine(isValidLocalDate, 'date locale attendue au format AAAA-MM-JJ');
const limit = (fallback: number) => z.coerce.number().int().min(1).max(100).default(fallback);
const sort = z.enum(['plays', 'duration']).default('plays');

/** Filtres communs : période (dates locales, bornes incluses), utilisateur, bibliothèque, type de média. */
const scopeShape = {
  from: localDate.optional(),
  to: localDate.optional(),
  since: z.iso.datetime({ offset: true, error: 'instant ISO 8601 attendu (ex. 2026-11-22T20:00:00Z)' }).optional(),
  userId: jellyfinId.optional(),
  /** Film, épisode, saison ou série. */
  itemId: jellyfinId.optional(),
  libraryId: jellyfinId.optional(),
  mediaType: z.enum(['Movie', 'Episode']).optional(),
};

/** Vérifie `from ≤ to` (les objets zod affinés ne peuvent plus être étendus : on affine à la fin). */
function withRange<T extends z.ZodRawShape>(shape: T) {
  return z.object({ ...scopeShape, ...shape }).refine(
    (value) => {
      const { from, to } = value as { from?: string; to?: string };
      return from === undefined || to === undefined || from <= to;
    },
    { message: '« from » doit précéder « to »', path: ['from'] },
  );
}

const scopeSchema = withRange({});
const topMediaSchema = withRange({ type: z.enum(['Movie', 'Series', 'Episode']).optional(), sort, limit: limit(10) });
const topUsersSchema = withRange({ sort, limit: limit(10) });
const breakdownSchema = withRange({ limit: limit(20) });
const timeseriesSchema = withRange({
  granularity: z.enum(['hour', 'day', 'week', 'month', 'year']).default('day'),
  groupBy: z.enum(['none', 'library', 'mediaType', 'user']).default('none'),
});
const compareSchema = z
  .object({ ...scopeShape, from: localDate, to: localDate, previousFrom: localDate.optional(), previousTo: localDate.optional() })
  .refine((value) => (value.previousFrom === undefined) === (value.previousTo === undefined), {
    message: '« previousFrom » et « previousTo » vont ensemble',
    path: ['previousFrom'],
  });
const genresSchema = withRange({ limit: limit(20) });
/** Liste des utilisateurs : mêmes filtres, sauf l'utilisateur lui-même (ignoré s'il est fourni). */
const usersSchema = scopeSchema.transform(({ userId: _userId, ...scope }) => scope);

/** Supprime les clés `undefined` (option `exactOptionalPropertyTypes`). */
function defined<T extends Record<string, unknown>>(value: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as { [K in keyof T]: Exclude<T[K], undefined> };
}

async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof StatsRangeError) throw new HttpError(400, 'VALIDATION_ERROR', error.message);
    throw error;
  }
}

/** Statistiques (`/stats/*`, `/users`, `/users/:id/stats`, `/items/:id/stats`, `/libraries/:id/stats`) et liste des bibliothèques. */
export class StatsController {
  constructor(private readonly stats: StatsQueryService) {}

  overview = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.overview(defined(scopeSchema.parse(req.query))));
  };

  topMedia = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.topMedia(defined(topMediaSchema.parse(req.query))));
  };

  topUsers = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.topUsers(defined(topUsersSchema.parse(req.query))));
  };

  topClients = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.sessionBreakdown({ ...defined(breakdownSchema.parse(req.query)), by: 'client' }));
  };

  playMethods = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.sessionBreakdown({ ...defined(breakdownSchema.parse(req.query)), by: 'playMethod' }));
  };

  timeseries = async (req: Request, res: Response): Promise<void> => {
    const query = defined(timeseriesSchema.parse(req.query));
    res.json(await guard(() => this.stats.timeseries(query)));
  };

  heatmap = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.heatmap(defined(scopeSchema.parse(req.query))));
  };

  compare = async (req: Request, res: Response): Promise<void> => {
    const query = defined(compareSchema.parse(req.query));
    res.json(await guard(() => this.stats.compare(query)));
  };

  genres = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.genres(defined(genresSchema.parse(req.query))));
  };

  users = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.stats.users(defined(usersSchema.parse(req.query))));
  };

  user = async (req: Request, res: Response): Promise<void> => {
    const body = await this.stats.userStats(jellyfinId.parse(req.params['id']));
    if (!body) throw new HttpError(404, 'NOT_FOUND', 'Utilisateur introuvable.');
    res.json(body);
  };

  item = async (req: Request, res: Response): Promise<void> => {
    const body = await this.stats.itemStats(jellyfinId.parse(req.params['id']));
    if (!body) throw new HttpError(404, 'NOT_FOUND', 'Média introuvable.');
    res.json(body);
  };

  libraries = async (req: Request, res: Response): Promise<void> => {
    const { from, to, since } = defined(scopeSchema.parse(req.query));
    res.json(await this.stats.libraries(defined({ from, to, since })));
  };

  library = async (req: Request, res: Response): Promise<void> => {
    const body = await this.stats.libraryStats(jellyfinId.parse(req.params['id']));
    if (!body) throw new HttpError(404, 'NOT_FOUND', 'Bibliothèque introuvable.');
    res.json(body);
  };
}
