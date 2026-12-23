import type { LiveSessionsResponse, LiveStatusResponse } from '@contracts';
import type { Request, Response } from 'express';
import type { RealtimeService } from '../../ingestion/realtime-service.js';
import type { EventStore } from '../../services/events/event-store.js';
import type { LiveSessionsService } from '../../services/live/live-sessions.js';

const iso = (date: Date | null) => (date ? date.toISOString() : null);

/** État du suivi en temps réel, compteurs d'événements et lectures en cours. */
export class LiveController {
  constructor(
    private readonly realtime: RealtimeService,
    private readonly eventStore: EventStore,
    private readonly liveSessions: LiveSessionsService,
  ) {}

  sessions = (_req: Request, res: Response): void => {
    const body: LiveSessionsResponse = this.liveSessions.list();
    // Données de l'instant : jamais en cache.
    res.set('Cache-Control', 'no-store').json(body);
  };

  status = (_req: Request, res: Response): void => {
    const realtime = this.realtime.getStatus();
    const events = this.eventStore.getStats();
    const body: LiveStatusResponse = {
      realtime: { ...realtime, lastSnapshotAt: iso(realtime.lastSnapshotAt) },
      events: {
        ...events,
        lastInsertedAt: iso(events.lastInsertedAt),
        lastError: events.lastError ? { message: events.lastError.message, at: events.lastError.at.toISOString() } : null,
      },
    };
    res.json(body);
  };
}
