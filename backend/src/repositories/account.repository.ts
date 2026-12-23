import type { Db } from '../db/database.js';

export interface StoredAccount {
  username: string;
  passwordHash: string;
  createdAt: Date;
  passwordChangedAt: Date;
}

/** Erreur MariaDB « clé en double » (ER_DUP_ENTRY). */
function isDuplicateEntry(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ER_DUP_ENTRY';
}

/**
 * Le compte unique de l'application (table app_account, une seule ligne `id = 1`).
 * Seules l'empreinte scrypt du mot de passe et l'empreinte SHA-256 de la phrase de secours sont stockées.
 */
export class AccountRepository {
  constructor(private readonly db: Db) {}

  async get(): Promise<StoredAccount | null> {
    const row = await this.db
      .selectFrom('app_account')
      .select(['username', 'password_hash', 'created_at', 'password_changed_at'])
      .where('id', '=', 1)
      .executeTakeFirst();
    if (!row) return null;
    return {
      username: row.username,
      passwordHash: row.password_hash,
      createdAt: row.created_at,
      passwordChangedAt: row.password_changed_at,
    };
  }

  async exists(): Promise<boolean> {
    return (await this.get()) !== null;
  }

  /**
   * Crée le compte. `false` s'il existe déjà : la clé primaire fixe garantit qu'une seule création
   * aboutit, même si deux demandes arrivent en même temps.
   */
  async create(account: { username: string; passwordHash: string; now: Date }): Promise<boolean> {
    try {
      await this.db
        .insertInto('app_account')
        .values({
          id: 1,
          username: account.username,
          password_hash: account.passwordHash,
          created_at: account.now,
          password_changed_at: account.now,
        })
        .execute();
      return true;
    } catch (error) {
      if (isDuplicateEntry(error)) return false;
      throw error;
    }
  }

  /** Empreinte et date de la phrase de secours ; `null` sans compte. */
  async getRecoveryPhrase(): Promise<{ hash: string | null; createdAt: Date | null } | null> {
    const row = await this.db
      .selectFrom('app_account')
      .select(['recovery_phrase_hash', 'recovery_phrase_created_at'])
      .where('id', '=', 1)
      .executeTakeFirst();
    return row ? { hash: row.recovery_phrase_hash, createdAt: row.recovery_phrase_created_at } : null;
  }

  /** Remplace la phrase de secours (l'ancienne ne sert plus). `false` si aucun compte n'existe. */
  async setRecoveryPhrase(hash: string, now: Date): Promise<boolean> {
    const result = await this.db
      .updateTable('app_account')
      .set({ recovery_phrase_hash: hash, recovery_phrase_created_at: now })
      .where('id', '=', 1)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  /** `false` si aucun compte n'existe. */
  async updatePassword(passwordHash: string, now: Date): Promise<boolean> {
    const result = await this.db
      .updateTable('app_account')
      .set({ password_hash: passwordHash, password_changed_at: now })
      .where('id', '=', 1)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }
}
