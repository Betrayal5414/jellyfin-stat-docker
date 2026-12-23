import { defineConfig } from 'vitest/config';

/**
 * Tests d'intégration : base MariaDB de test réelle (jellyfin_stat_test, Docker local).
 * La base est recréée au début de la série ; les fichiers s'exécutent l'un après l'autre.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    globalSetup: ['test/integration/support/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
