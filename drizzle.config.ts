import { defineConfig } from 'drizzle-kit';

// drizzle-kit does not read .env.local on its own
try {
  process.loadEnvFile('.env.local');
} catch {
  // no file: DATABASE_URL may already be in the environment
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local.');

export default defineConfig({
  dialect: 'mysql',
  schema: './lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url },
});
