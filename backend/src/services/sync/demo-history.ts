import { diffSessions, type TrackerState } from '../../ingestion/session-diff.js';
import { DemoClient } from '../../integrations/demo/demo-client.js';
import type { EventStore } from '../events/event-store.js';
import type { SessionBuilder } from '../sessions/session-builder.js';

/**
 * Historique de démonstration : rejoue les lectures simulées du DemoClient sur une période passée,
 * à travers EXACTEMENT la même chaîne que les vraies lectures (moteur de différences → événements
 * bruts → sessions). Les données obtenues ont donc la même forme que des données réelles.
 */
export interface DemoHistoryOptions {
  from: Date;
  to: Date;
  /** Pas de simulation : un état des sessions toutes les `stepMs`. */
  stepMs: number;
  progressIntervalMs?: number;
  onProgress?: (done: number, total: number) => void;
}

export interface DemoHistoryStats {
  snapshots: number;
  events: number;
}

export async function replayDemoHistory(
  eventStore: Pick<EventStore, 'record'>,
  builder: Pick<SessionBuilder, 'handle' | 'afterSnapshot'>,
  options: DemoHistoryOptions,
): Promise<DemoHistoryStats> {
  let state: TrackerState = new Map();
  let events = 0;
  const total = Math.ceil((options.to.getTime() - options.from.getTime()) / options.stepMs);
  for (let i = 0; i <= total; i += 1) {
    const at = new Date(Math.min(options.from.getTime() + i * options.stepMs, options.to.getTime()));
    const sessions = await new DemoClient(() => at).getSessions();
    const result = diffSessions(state, sessions, at, { source: 'demo', progressIntervalMs: options.progressIntervalMs ?? 30_000 });
    state = result.state;
    for (const observation of result.observations) {
      const recorded = await eventStore.record({ ...observation.event, receivedAt: at });
      if (recorded.status === 'inserted') {
        events += 1;
        await builder.handle(observation, recorded.id);
      }
    }
    await builder.afterSnapshot();
    if (i % 500 === 0) options.onProgress?.(i, total);
  }
  return { snapshots: total + 1, events };
}
