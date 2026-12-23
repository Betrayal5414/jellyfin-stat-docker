import { defineConfig } from 'vitest/config';

/**
 * Mesure des temps de réponse de l'API sur l'export Jellystat réel (phase 23), dans la base de test
 * recréée (jamais la base de développement). Lancement : `npm --prefix backend run test:perf`.
 * Ignoré si `doc/jellystat-export.jsonl` est absent (fichier non versionné).
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/perf/**/*.test.ts'],
    globalSetup: ['test/integration/support/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 900_000,
    hookTimeout: 900_000,
  },
});
