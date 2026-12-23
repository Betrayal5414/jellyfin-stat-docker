import { sql, type Kysely } from 'kysely';
import { ASCII_KEY, JF_ID, executeAll } from './sql-types.js';

/**
 * Médias recréés par Jellyfin (30/11/2026). Quand des fichiers sont supprimés puis remis (pack d'une
 * saison complète, déplacement de bibliothèque…), Jellyfin crée de nouveaux identifiants : l'ancienne
 * fiche est archivée avec ses lectures. Pour rattacher ces lectures à la nouvelle fiche :
 * - identifiants des bases de métadonnées (`ProviderIds` de Jellyfin : IMDb, TMDB, TVDB), remplis à
 *   la prochaine synchronisation ; les fiches déjà archivées n'en auront jamais (repli sur le nom) ;
 * - `replaced_by` : sur une fiche archivée (série, saison, épisode ou film), la fiche qui la remplace
 *   et vers laquelle ses lectures ont été déplacées.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`ALTER TABLE media_items
      ADD COLUMN imdb_id     ${ASCII_KEY(32)} NULL AFTER primary_blurhash,
      ADD COLUMN tmdb_id     ${ASCII_KEY(32)} NULL AFTER imdb_id,
      ADD COLUMN tvdb_id     ${ASCII_KEY(32)} NULL AFTER tmdb_id,
      ADD COLUMN replaced_by ${JF_ID} NULL AFTER archived_at,
      ADD KEY ix_media_items_imdb (imdb_id),
      ADD KEY ix_media_items_tmdb (tmdb_id),
      ADD KEY ix_media_items_tvdb (tvdb_id),
      ADD CONSTRAINT fk_media_items_replaced_by FOREIGN KEY (replaced_by) REFERENCES media_items (id)`,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await executeAll(db, [
    sql`ALTER TABLE media_items DROP FOREIGN KEY fk_media_items_replaced_by`,
    sql`ALTER TABLE media_items
      DROP KEY fk_media_items_replaced_by,
      DROP KEY ix_media_items_imdb,
      DROP KEY ix_media_items_tmdb,
      DROP KEY ix_media_items_tvdb,
      DROP COLUMN imdb_id,
      DROP COLUMN tmdb_id,
      DROP COLUMN tvdb_id,
      DROP COLUMN replaced_by`,
  ]);
}
