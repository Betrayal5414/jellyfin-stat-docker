import type { PlaybackEventListResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { PlaybackEventRepository } from '../../repositories/playback-event.repository.js';
import { EVENT_TYPES } from '../../services/events/raw-event.js';
import { toEventDto } from './history.controller.js';

const jellyfinId = z.string().regex(/^[0-9a-f]{32}$/, 'identifiant Jellyfin attendu (32 caractères hexadécimaux)');

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.coerce.number().int().positive().optional(),
  sessionId: z.coerce.number().int().positive().optional(),
  jellyfinSessionId: z.string().min(1).max(64).optional(),
  userId: jellyfinId.optional(),
  itemId: jellyfinId.optional(),
  type: z.enum(EVENT_TYPES).optional(),
});

/** Consultation des événements bruts (lecture seule). */
export class EventsController {
  constructor(private readonly events: PlaybackEventRepository) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = listQuerySchema.parse(req.query);
    const rows = await this.events.list({
      limit: query.limit,
      ...(query.before === undefined ? {} : { beforeId: query.before }),
      ...(query.sessionId === undefined ? {} : { sessionId: query.sessionId }),
      ...(query.jellyfinSessionId === undefined ? {} : { jellyfinSessionId: query.jellyfinSessionId }),
      ...(query.userId === undefined ? {} : { userId: query.userId }),
      ...(query.itemId === undefined ? {} : { itemId: query.itemId }),
      ...(query.type === undefined ? {} : { type: query.type }),
    });
    const body: PlaybackEventListResponse = {
      items: rows.map(toEventDto),
      nextCursor: rows.length === query.limit ? (rows.at(-1)?.id ?? null) : null,
    };
    res.json(body);
  };
}
