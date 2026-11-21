import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    // reads .env.local (never committed) so the database tests find TEST_DATABASE_URL
    setupFiles: ['./tests/setup.ts'],
    // later tests share one test database, so files run one after another
    fileParallelism: false,
  },
});
