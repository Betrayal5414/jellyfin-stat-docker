import type { Db } from '../db/database.js';

export interface ExclusionUserRow {
  id: string;
  name: string;
  /** Étiquette de la photo de profil dans Jellyfin (`null` : pas de photo). */
  primaryImageTag: string | null;
  isAdministrator: boolean;
  archived: boolean;
  excluded: boolean;
}

export interface ExclusionLibraryRow {
  id: string;
  name: string;
  collectionType: string | null;
  tracked: boolean;
}

/**
 * Exclusions des statistiques : utilisateurs exclus (`users.excluded_from_stats`) et bibliothèques
 * non suivies (`libraries.is_tracked`). Seuls ces drapeaux sont modifiés : la synchronisation du
 * catalogue ne les touche jamais, et l'historique n'est jamais filtré par eux.
 * Les bibliothèques supprimées de Jellyfin (archivées) ne sont ni listées ni modifiées : elles
 * gardent leur état de suivi.
 */
export class ExclusionRepository {
  constructor(private readonly db: Db) {}

  async list(): Promise<{ users: ExclusionUserRow[]; libraries: ExclusionLibraryRow[] }> {
    const [users, libraries] = await Promise.all([
      this.db
        .selectFrom('users')
        .select(['id', 'name', 'primary_image_tag', 'is_administrator', 'archived_at', 'excluded_from_stats'])
        .orderBy('name')
        .orderBy('id')
        .execute(),
      this.db
        .selectFrom('libraries')
        .select(['id', 'name', 'collection_type', 'is_tracked'])
        .where('archived_at', 'is', null)
        .orderBy('name')
        .orderBy('id')
        .execute(),
    ]);
    return {
      users: users.map((row) => ({
        id: row.id,
        name: row.name,
        primaryImageTag: row.primary_image_tag,
        isAdministrator: row.is_administrator === 1,
        archived: row.archived_at !== null,
        excluded: row.excluded_from_stats === 1,
      })),
      libraries: libraries.map((row) => ({
        id: row.id,
        name: row.name,
        collectionType: row.collection_type,
        tracked: row.is_tracked === 1,
      })),
    };
  }

  /**
   * Remplace les deux listes en une transaction : les utilisateurs donnés sont exclus (les autres
   * réintégrés), les bibliothèques données ne sont plus suivies (les autres le redeviennent, sauf
   * les bibliothèques supprimées de Jellyfin, laissées telles quelles).
   * Renvoie le nombre de lignes modifiées (0 : rien n'a changé).
   */
  async replace(excludedUserIds: readonly string[], untrackedLibraryIds: readonly string[]): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      let changed = 0;
      const users = await trx.selectFrom('users').select(['id', 'excluded_from_stats']).execute();
      const excluded = new Set(excludedUserIds);
      for (const user of users) {
        const target = excluded.has(user.id) ? 1 : 0;
        if (user.excluded_from_stats === target) continue;
        await trx.updateTable('users').set({ excluded_from_stats: target }).where('id', '=', user.id).execute();
        changed += 1;
      }
      const libraries = await trx.selectFrom('libraries').select(['id', 'is_tracked']).where('archived_at', 'is', null).execute();
      const untracked = new Set(untrackedLibraryIds);
      for (const library of libraries) {
        const target = untracked.has(library.id) ? 0 : 1;
        if (library.is_tracked === target) continue;
        await trx.updateTable('libraries').set({ is_tracked: target }).where('id', '=', library.id).execute();
        changed += 1;
      }
      return changed;
    });
  }
}
