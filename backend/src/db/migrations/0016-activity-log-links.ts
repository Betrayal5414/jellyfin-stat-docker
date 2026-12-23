import { sql, type Kysely } from 'kysely';

/**
 * Lectures du journal d'activité rattachées à la mauvaise session (19/12/2026). Le rattrapage par
 * le journal relie une paire démarrage → arrêt aux sessions suivies en direct qui la couvrent,
 * période élargie de 15 s. Quand plusieurs la couvrent (deux lectures enchaînées à quelques
 * secondes, reprise de Wholphin ; ou une lecture vue en plusieurs morceaux), la plus ancienne
 * recevait les deux événements. Le rattrapage relie désormais le démarrage à la session couvrante
 * dont le début est le plus proche, et l'arrêt à celle dont la fin est la plus proche
 * (`PlaybackSessionRepository.findCovering`) ; cette migration applique la même règle aux paires
 * déjà rattachées.
 *
 * - Paires : dans chaque session, chaque démarrage du journal avec l'arrêt du journal qui le suit (le
 *   rattrapage reliait toujours les deux à la même session).
 * - Seules les paires rattachées à une lecture suivie en direct ou importée sont revues : une
 *   session créée par le rattrapage n'a que les événements de sa paire.
 * - Seul `playback_events.session_id` change : sessions et statistiques ne bougent pas.
 */
const TOLERANCE_MS = 15_000;

interface ActivityEventRow {
  id: number;
  type: 'start' | 'stop';
  occurred_at: Date;
  user_id: string;
  item_id: string;
  session_id: number;
}

interface CandidateRow {
  id: number;
  started_at: Date;
  ended_at: Date;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  const { rows } = await sql<ActivityEventRow>`
    SELECT e.id, e.type, e.occurred_at, e.user_id, e.item_id, e.session_id
    FROM playback_events e
    JOIN playback_sessions s ON s.id = e.session_id
    WHERE e.source = 'activity_log'
      AND e.type IN ('start', 'stop')
      AND e.user_id IS NOT NULL
      AND e.item_id IS NOT NULL
      AND s.source <> 'activity_log'
    ORDER BY e.session_id, e.occurred_at, e.id
  `.execute(db);

  for (let index = 0; index < rows.length - 1; index += 1) {
    const start = rows[index];
    const stop = rows[index + 1];
    if (!start || !stop || start.type !== 'start' || stop.type !== 'stop' || start.session_id !== stop.session_id) continue;
    index += 1;

    const { rows: candidates } = await sql<CandidateRow>`
      SELECT id, started_at, COALESCE(ended_at, last_event_at) AS ended_at
      FROM playback_sessions
      WHERE user_id = ${start.user_id}
        AND item_id = ${start.item_id}
        AND started_at <= ${new Date(stop.occurred_at.getTime() + TOLERANCE_MS)}
        AND COALESCE(ended_at, last_event_at) >= ${new Date(start.occurred_at.getTime() - TOLERANCE_MS)}
      ORDER BY started_at, id
    `.execute(db);
    if (candidates.length === 0) continue;
    const nearest = (distance: (row: CandidateRow) => number) =>
      Number(candidates.reduce((best, row) => (distance(row) < distance(best) ? row : best)).id);
    const atStart = nearest((row) => Math.abs(new Date(row.started_at).getTime() - start.occurred_at.getTime()));
    const atEnd = nearest((row) => Math.abs(new Date(row.ended_at).getTime() - stop.occurred_at.getTime()));

    if (atStart !== Number(start.session_id)) {
      await sql`UPDATE playback_events SET session_id = ${atStart} WHERE id = ${start.id}`.execute(db);
    }
    if (atEnd !== Number(stop.session_id)) {
      await sql`UPDATE playback_events SET session_id = ${atEnd} WHERE id = ${stop.id}`.execute(db);
    }
  }
}

/** Rien à défaire : le nouveau rattachement reste juste. */
export async function down(): Promise<void> {}
