import { sql, type Kysely } from 'kysely';

/**
 * Départ d'une reprise noté à 0 (03/12/2026) : Jellyfin for Android signale parfois le démarrage
 * d'une reprise à la position 0, en pause, puis envoie le point de reprise une à deux secondes plus
 * tard. Le suivi en direct retient désormais ce point de reprise (`session-accounting.ts`) ; cette
 * migration applique la même règle aux lectures déjà suivies : premier événement du direct en pause
 * à 0, événement suivant au moins 15 s plus loin dans le média, arrivé dans les 15 secondes.
 * Les événements ne changent pas.
 * La version des paramètres augmente : au démarrage, la reconstruction des statistiques regroupe
 * ces reprises sans intervention.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE playback_sessions ps
    JOIN (
      SELECT session_id,
        MAX(CASE WHEN rn = 1 THEN position_ticks END) AS first_position,
        MAX(CASE WHEN rn = 1 THEN is_paused END) AS first_paused,
        MAX(CASE WHEN rn = 2 THEN position_ticks END) AS next_position,
        MAX(CASE WHEN rn = 2 THEN occurred_at END) AS next_at
      FROM (
        SELECT session_id, position_ticks, is_paused, occurred_at,
          ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY occurred_at, id) AS rn
        FROM playback_events
        WHERE source = 'websocket' AND session_id IS NOT NULL
      ) ordered
      WHERE rn <= 2
      GROUP BY session_id
    ) first_events ON first_events.session_id = ps.id
    SET ps.start_position_ticks = first_events.next_position
    WHERE ps.source = 'websocket'
      AND ps.start_position_ticks = 0
      AND first_events.first_position = 0
      AND first_events.first_paused = 1
      AND first_events.next_position >= 150000000
      AND first_events.next_at <= ps.started_at + INTERVAL 15 SECOND
  `.execute(db);
  await sql`UPDATE app_settings
    SET value = JSON_SET(value, '$.version', COALESCE(CAST(JSON_VALUE(value, '$.version') AS INTEGER), 1) + 1)
    WHERE ${sql.ref('key')} = 'stats' AND JSON_VALID(value)`.execute(db);
}

/** Rien à défaire : la position de départ corrigée reste juste. */
export async function down(): Promise<void> {}
