import { sql, type Kysely } from 'kysely';

/**
 * Compression de la colonne `playback_events.payload` (copie JSON de la session Jellyfin).
 *
 * Compression de colonne MariaDB (zlib), transparente pour l'application : les valeurs sont
 * écrites et relues en texte, MariaDB compresse et décompresse lui-même. Le type JSON devient
 * LONGTEXT COMPRESSED ; le contrôle de validité du JSON est conservé par une contrainte explicite.
 *
 * Validé sur MariaDB 11.4.4 (version du serveur de production) avec de vrais événements : place sur le
 * disque divisée par 4, données identiques après conversion (même empreinte), contrôle JSON actif,
 * fonctions JSON utilisables, sauvegarde mariadb-dump en texte clair.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE playback_events
      MODIFY payload LONGTEXT COMPRESSED NULL,
      ADD CONSTRAINT ck_playback_events_payload_json CHECK (payload IS NULL OR JSON_VALID(payload))
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE playback_events
      DROP CONSTRAINT ck_playback_events_payload_json,
      MODIFY payload JSON NULL
  `.execute(db);
}
