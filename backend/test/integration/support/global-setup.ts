import { pingDatabase } from '../../../src/db/database.js';
import { createTestDatabase, recreateTestSchema } from './database.js';

/** Recrée le schéma de la base de test une fois, avant toute la série. */
export default async function setup(): Promise<void> {
  const db = createTestDatabase();
  try {
    if (!(await pingDatabase(db))) {
      throw new Error(
        'Base de test injoignable. Démarrer la base locale (npm run db:dev:up, depuis la racine) puis relancer.',
      );
    }
    await recreateTestSchema(db);
  } finally {
    await db.destroy();
  }
}
