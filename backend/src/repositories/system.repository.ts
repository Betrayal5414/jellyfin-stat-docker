import { sql } from 'kysely';
import type { Db } from '../db/database.js';

export interface DatabaseOverview {
  version: string;
  sizeBytes: number | null;
  counts: {
    users: number;
    libraries: number;
    mediaItems: number;
    sessions: number;
    hiddenSessions: number;
    events: number;
    watches: number;
  };
}

/** Informations sur la base pour la page « À propos » : version, taille, volume des données. */
export class SystemRepository {
  constructor(private readonly db: Db) {}

  async overview(): Promise<DatabaseOverview> {
    const count = (table: 'users' | 'libraries' | 'media_items' | 'playback_sessions' | 'playback_events' | 'stat_watches') =>
      this.db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .executeTakeFirstOrThrow()
        .then((row) => Number(row.n));
    const [version, size, users, libraries, mediaItems, sessions, hidden, events, watches] = await Promise.all([
      sql<{ version: string }>`SELECT VERSION() AS version`.execute(this.db),
      sql<{ size: number | null }>`
        SELECT SUM(DATA_LENGTH + INDEX_LENGTH) AS size FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
      `.execute(this.db),
      count('users'),
      count('libraries'),
      count('media_items'),
      count('playback_sessions'),
      this.db
        .selectFrom('playback_sessions')
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('hidden_at', 'is not', null)
        .executeTakeFirstOrThrow()
        .then((row) => Number(row.n)),
      count('playback_events'),
      count('stat_watches'),
    ]);
    const bytes = size.rows[0]?.size;
    return {
      version: version.rows[0]?.version ?? '',
      sizeBytes: bytes === null || bytes === undefined ? null : Number(bytes),
      counts: { users, libraries, mediaItems, sessions, hiddenSessions: hidden, events, watches },
    };
  }
}
