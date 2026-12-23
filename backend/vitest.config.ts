import { defineConfig } from 'vitest/config';

/** Tests unitaires : aucune dépendance externe (ni base de données, ni réseau). */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/unit/**/*.test.ts'],
  },
});
