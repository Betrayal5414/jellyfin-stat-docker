import { sql, type Kysely } from 'kysely';

/**
 * Compression de `media_files.media_streams` (description technique des flux vidéo, audio et
 * sous-titres de chaque fichier, environ 5 Ko par média). Même mécanisme que la migration 0006,
 * validé sur MariaDB 11.4.4 : compression transparente, contrôle de validité du JSON conservé.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE media_files
      MODIFY media_streams LONGTEXT COMPRESSED NULL,
      ADD CONSTRAINT ck_media_files_streams_json CHECK (media_streams IS NULL OR JSON_VALID(media_streams))
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE media_files
      DROP CONSTRAINT ck_media_files_streams_json,
      MODIFY media_streams JSON NULL
  `.execute(db);
}
