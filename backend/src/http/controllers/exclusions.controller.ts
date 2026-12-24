import type { ExclusionsResponse, UpdateExclusionsResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { ExclusionsState, ExclusionsService } from '../../services/settings/exclusions.js';
import { HttpError } from '../http-error.js';

const jellyfinId = z.string().regex(/^[0-9a-f]{32}$/, 'Jellyfin identifier expected (32 hexadecimal characters)');
const updateSchema = z
  .object({
    excludedUserIds: z.array(jellyfinId).max(1000),
    untrackedLibraryIds: z.array(jellyfinId).max(1000),
  })
  .strict();

const toResponse = (state: ExclusionsState): ExclusionsResponse => ({
  users: state.users.map((user) => ({ ...user })),
  libraries: state.libraries.map((library) => ({ ...library })),
});

/** Exclusions des statistiques (`GET/PUT /settings/exclusions`). */
export class ExclusionsController {
  constructor(private readonly exclusions: ExclusionsService) {}

  get = async (_req: Request, res: Response): Promise<void> => {
    res.json(toResponse(await this.exclusions.get()));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { excludedUserIds, untrackedLibraryIds } = updateSchema.parse(req.body ?? {});
    const outcome = await this.exclusions.update([...new Set(excludedUserIds)], [...new Set(untrackedLibraryIds)]);
    if (!outcome.ok) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'exclusions.unknownIds', {
        details: {
        unknownUserIds: outcome.unknownUserIds,
        unknownLibraryIds: outcome.unknownLibraryIds,
        },
      });
    }
    const body: UpdateExclusionsResponse = { ...toResponse(outcome.state), rebuildRequested: outcome.changed };
    res.json(body);
  };
}
