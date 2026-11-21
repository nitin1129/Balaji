// Vitest does not read .env.local on its own. loadEnvFile never overrides
// variables that are already set, so a real environment still wins.
try {
  process.loadEnvFile('.env.local');
} catch {
  // no .env.local: tests that need the database say so themselves
}
