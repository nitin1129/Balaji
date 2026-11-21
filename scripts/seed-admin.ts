/*
 * Create the first admin, or reset an admin's password.
 *
 *   npm run seed:admin -- --email owner@example.com --password "a long pass phrase" --name "Owner"
 *
 * Uses DATABASE_URL from the environment or .env.local. Running it again for an email that
 * already has an admin sets the new password and switches the account back on.
 */
import { parseArgs } from 'node:util';
import { connect } from '@/lib/db/client';
import { env } from '@/lib/env';
import { upsertAdmin } from '@/lib/server/users';

const USAGE = 'Usage: npm run seed:admin -- --email <email> --password <password> --name <name>';

async function main() {
  try {
    process.loadEnvFile('.env.local');
  } catch {
    // no .env.local: the environment must hold DATABASE_URL and the rest
  }

  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      password: { type: 'string' },
      name: { type: 'string' },
    },
  });
  const email = values.email?.trim() ?? '';
  const password = values.password ?? '';
  const name = values.name?.trim() ?? '';

  const problems: string[] = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('--email must be an email address');
  if (password.length < 10) problems.push('--password must be at least 10 characters');
  if (!name) problems.push('--name is required');
  if (problems.length) {
    console.error(`${problems.join('\n')}\n\n${USAGE}`);
    process.exitCode = 1;
    return;
  }

  const { db, pool } = connect(env.DATABASE_URL, 1);
  try {
    const result = await upsertAdmin({ email, password, name }, db);
    console.log(
      result.created
        ? `Created admin ${email} (user ${result.id}). They can sign in at /login.`
        : `Admin ${email} already existed (user ${result.id}): password updated and account switched on.`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
