import type { Db } from '../../../src/db/database.js';
import { hashPassword } from '../../../src/lib/password.js';
import { AccountRepository } from '../../../src/repositories/account.repository.js';

/** Empreintes déjà calculées (scrypt est volontairement lent). */
const hashes = new Map<string, Promise<string>>();

/**
 * Garantit que le compte de l'application existe avec ce nom et ce mot de passe (remplace celui
 * d'un test précédent). À appeler avant de se connecter dans un test d'intégration.
 */
export async function ensureTestAccount(db: Db, username: string, password: string): Promise<void> {
  if (!hashes.has(password)) hashes.set(password, hashPassword(password));
  const passwordHash = await (hashes.get(password) as Promise<string>);
  await db.deleteFrom('app_account').execute();
  await new AccountRepository(db).create({ username, passwordHash, now: new Date('2026-11-01T00:00:00.000Z') });
}
