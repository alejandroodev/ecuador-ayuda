import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    // Crear Postgres en memoria (PGlite) y aplicar el esquema puede pasar de 10 s si la otra suite corre a la vez.
    hookTimeout: 60_000,
  },
});
