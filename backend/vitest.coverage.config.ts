import { defineConfig } from 'vitest/config';

/**
 * Couverture du backend (phase 22) : tests unitaires ET d'intégration ensemble, car les deux comptent.
 * Même contraintes que les tests d'intégration (base MariaDB de test recréée, fichiers l'un après
 * l'autre). Cible : 80 % des lignes sur `ingestion/`, `services/stats/` et `importers/`.
 * Lancement : `npm --prefix backend run test:coverage` ; rapport détaillé dans `backend/coverage/`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/unit/**/*.test.ts', 'test/integration/**/*.test.ts'],
    globalSetup: ['test/integration/support/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'text', 'html'],
      reportsDirectory: 'coverage',
      thresholds: {
        'src/ingestion/**': { lines: 80 },
        'src/services/stats/**': { lines: 80 },
        'src/importers/**': { lines: 80 },
      },
    },
  },
});
