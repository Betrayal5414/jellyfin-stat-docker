import type { Db } from '../db/database.js';
import type { AuthSessionsTable } from '../db/schema.js';

export interface NewAuthSession {
  tokenHash: string;
  userId: string;
  userName: string;
  authSource: AuthSessionsTable['auth_source'];
  createdAt: Date;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
}

export interface StoredAuthSession {
  id: number;
  userId: string;
  userName: string;
  authSource: AuthSessionsTable['auth_source'];
  expiresAt: Date;
  lastSeenAt: Date;
}

/** Sessions de connexion. Seule l'empreinte SHA-256 du jeton est stockée, jamais le jeton. */
export class AuthSessionRepository {
  constructor(private readonly db: Db) {}

  async create(session: NewAuthSession): Promise<void> {
    await this.db
      .insertInto('auth_sessions')
      .values({
        token_hash: session.tokenHash,
        user_id: session.userId,
        user_name: session.userName,
        auth_source: session.authSource,
        created_at: session.createdAt,
        expires_at: session.expiresAt,
        last_seen_at: session.createdAt,
        ip: session.ip,
        user_agent: session.userAgent,
      })
      .execute();
  }

  /** Session non révoquée et non expirée à l'instant `now`. */
  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<StoredAuthSession | null> {
    const row = await this.db
      .selectFrom('auth_sessions')
      .select(['id', 'user_id', 'user_name', 'auth_source', 'expires_at', 'last_seen_at'])
      .where('token_hash', '=', tokenHash)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', now)
      .executeTakeFirst();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      userName: row.user_name,
      authSource: row.auth_source,
      expiresAt: row.expires_at,
      lastSeenAt: row.last_seen_at,
    };
  }

  async touch(id: number, lastSeenAt: Date, expiresAt: Date): Promise<void> {
    await this.db
      .updateTable('auth_sessions')
      .set({ last_seen_at: lastSeenAt, expires_at: expiresAt })
      .where('id', '=', id)
      .execute();
  }

  /** Révoque toutes les sessions ouvertes, sauf éventuellement celle indiquée (changement de mot de passe). */
  async revokeAll(now: Date, exceptId?: number): Promise<number> {
    let query = this.db.updateTable('auth_sessions').set({ revoked_at: now }).where('revoked_at', 'is', null);
    if (exceptId !== undefined) query = query.where('id', '!=', exceptId);
    const result = await query.executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  async revokeByTokenHash(tokenHash: string, now: Date): Promise<void> {
    await this.db
      .updateTable('auth_sessions')
      .set({ revoked_at: now })
      .where('token_hash', '=', tokenHash)
      .where('revoked_at', 'is', null)
      .execute();
  }
}
