import { sql, type Kysely } from 'kysely';

/**
 * Reprise par position (26/11/2026) : les lectures importées de Jellystat reçoivent leur position
 * de départ, lue dans leurs données d'origine (`PlayState.PositionTicks` de l'événement importé).
 * Jellystat note cette position quand il détecte la lecture et ne la met jamais à jour (vérifié
 * dans son code, `ActivityMonitor.js`). Seules les sessions importées sans position sont touchées ;
 * les événements ne changent pas.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE playback_sessions ps
    JOIN playback_events e ON e.session_id = ps.id AND e.source = 'jellystat_import'
    SET ps.start_position_ticks = CAST(JSON_VALUE(e.payload, '$.PlayState.PositionTicks') AS UNSIGNED)
    WHERE ps.source = 'jellystat_import'
      AND ps.start_position_ticks IS NULL
      AND JSON_VALUE(e.payload, '$.PlayState.PositionTicks') REGEXP '^[0-9]+$'
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`UPDATE playback_sessions SET start_position_ticks = NULL WHERE source = 'jellystat_import'`.execute(db);
}
