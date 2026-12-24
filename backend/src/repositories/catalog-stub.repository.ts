import { sql } from 'kysely';
import type { Db } from '../db/database.js';
import type { MediaItemType } from '../db/schema.js';
import type { MediaServerNowPlaying } from '../integrations/media-server.js';
import { PLACEHOLDER_NAMES } from '../lib/placeholder-names.js';

/**
 * Fiches minimales du catalogue, créées à partir d'une lecture en cours quand l'utilisateur,
 * l'appareil ou le média ne sont pas encore synchronisés (la synchronisation du catalogue les
 * complétera). Une fiche existante n'est jamais écrasée : seules les informations d'appareil
 * (nom, client, version, dernière activité) sont actualisées.
 * Les médias ainsi créés sont marqués `is_placeholder = 1` jusqu'à leur synchronisation.
 */

const ITEM_TYPES: ReadonlySet<string> = new Set(['Movie', 'Series', 'Season', 'Episode']);

function itemType(type: string): MediaItemType {
  return ITEM_TYPES.has(type) ? (type as MediaItemType) : 'Other';
}

export class CatalogStubRepository {
  constructor(private readonly db: Db) {}

  async ensureUser(user: { id: string; name: string | null }, now: Date): Promise<void> {
    await this.db
      .insertInto('users')
      .values({ id: user.id, name: user.name ?? PLACEHOLDER_NAMES.user, first_seen_at: now, last_synced_at: now })
      .onDuplicateKeyUpdate({ id: sql`id` })
      .execute();
  }

  async ensureDevice(
    device: { id: string; name: string | null; client: string | null; appVersion: string | null },
    now: Date,
  ): Promise<void> {
    await this.db
      .insertInto('devices')
      .values({
        id: device.id,
        name: device.name,
        client: device.client,
        app_version: device.appVersion,
        first_seen_at: now,
        last_seen_at: now,
      })
      .onDuplicateKeyUpdate({ name: device.name, client: device.client, app_version: device.appVersion, last_seen_at: now })
      .execute();
  }

  /**
   * Garantit l'existence du média (et de sa série et de sa saison pour un épisode).
   * Renvoie la bibliothèque connue du média ou de sa série (`null` tant que le catalogue n'est pas synchronisé).
   */
  async ensureItem(item: MediaServerNowPlaying, now: Date): Promise<{ libraryId: string | null }> {
    const stub = { is_placeholder: 1, first_seen_at: now, last_synced_at: now };
    const noChange = { id: sql<string>`id` };

    if (item.seriesId) {
      await this.db
        .insertInto('media_items')
        .values({ id: item.seriesId, type: 'Series', name: item.seriesName ?? PLACEHOLDER_NAMES.series, ...stub })
        .onDuplicateKeyUpdate(noChange)
        .execute();
    }
    if (item.seasonId) {
      await this.db
        .insertInto('media_items')
        .values({
          id: item.seasonId,
          type: 'Season',
          series_id: item.seriesId,
          name: item.seasonName ?? (item.parentIndexNumber != null ? `Saison ${item.parentIndexNumber}` : 'Saison'),
          index_number: item.parentIndexNumber,
          ...stub,
        })
        .onDuplicateKeyUpdate(noChange)
        .execute();
    }
    await this.db
      .insertInto('media_items')
      .values({
        id: item.itemId,
        type: itemType(item.itemType),
        series_id: item.seriesId,
        season_id: item.seasonId,
        name: item.name || PLACEHOLDER_NAMES.media,
        index_number: item.indexNumber,
        parent_index_number: item.parentIndexNumber,
        runtime_ticks: item.runtimeTicks,
        production_year: item.productionYear,
        ...stub,
      })
      .onDuplicateKeyUpdate(noChange)
      .execute();

    const ids = [item.itemId, item.seriesId].filter((id): id is string => Boolean(id));
    const rows = await this.db.selectFrom('media_items').select(['id', 'library_id']).where('id', 'in', ids).execute();
    const libraryOf = (id: string | null) => rows.find((row) => row.id === id)?.library_id ?? null;
    return { libraryId: libraryOf(item.itemId) ?? libraryOf(item.seriesId) };
  }

  /** Série, saison et durée d'un média connu du catalogue. */
  async itemContext(itemId: string): Promise<{ seriesId: string | null; seasonId: string | null; runtimeTicks: number | null } | null> {
    const row = await this.db
      .selectFrom('media_items')
      .select(['series_id', 'season_id', 'runtime_ticks'])
      .where('id', '=', itemId)
      .executeTakeFirst();
    return row ? { seriesId: row.series_id, seasonId: row.season_id, runtimeTicks: row.runtime_ticks } : null;
  }
}
