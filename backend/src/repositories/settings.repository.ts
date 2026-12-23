import type { Db } from '../db/database.js';

/** Paramètres applicatifs (table app_settings), stockés en JSON. */
export class SettingsRepository {
  constructor(private readonly db: Db) {}

  async get(key: string): Promise<unknown> {
    const row = await this.db.selectFrom('app_settings').select('value').where('key', '=', key).executeTakeFirst();
    return row === undefined ? undefined : (JSON.parse(row.value) as unknown);
  }

  async set(key: string, value: unknown): Promise<void> {
    const json = JSON.stringify(value);
    await this.db
      .insertInto('app_settings')
      .values({ key, value: json })
      .onDuplicateKeyUpdate({ value: json })
      .execute();
  }

  async delete(key: string): Promise<void> {
    await this.db.deleteFrom('app_settings').where('key', '=', key).execute();
  }
}
