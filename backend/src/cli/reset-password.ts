import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { hashPassword } from '../lib/password.js';
import { AccountRepository } from '../repositories/account.repository.js';
import { AuthSessionRepository } from '../repositories/auth-session.repository.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../services/auth/account-policy.js';
import { promptHidden, runCli } from './support.js';

/**
 * Réinitialise le mot de passe du compte de l'application (mot de passe oublié). Il faut un accès
 * au serveur : c'est ce qui remplace l'ancien compte de secours du fichier .env.
 * Le nouveau mot de passe est saisi sans écho ; toutes les sessions ouvertes sont fermées.
 */
await runCli(async () => {
  const config = loadConfig();
  const db = createDatabase(config.db);
  try {
    const accounts = new AccountRepository(db);
    const account = await accounts.get();
    if (!account) {
      throw new Error('No account exists yet: open the application and follow the first-launch wizard.');
    }
    console.log(`Application account: ${account.username}`);
    const password = await promptHidden('New password: ');
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new Error(`The password must contain at least ${PASSWORD_MIN_LENGTH} characters.`);
    }
    if ((await promptHidden('Confirm: ')) !== password) {
      throw new Error('The two entries do not match.');
    }
    const now = new Date();
    await accounts.updatePassword(await hashPassword(password), now);
    const revoked = await new AuthSessionRepository(db).revokeAll(now);
    console.log(`\nPassword changed. Sessions closed: ${revoked}. Sign in again in the application.`);
  } finally {
    await db.destroy();
  }
});
