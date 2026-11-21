/*
 * Bring every stored phone number to the one form normalizePhone gives, so each number is one
 * identity ("+91 98400 12345", "09840012345" and "9840012345" all become "9840012345").
 *
 *   npm run db:normalize-phones            show what would change
 *   npm run db:normalize-phones -- --apply change it
 *
 * Uses DATABASE_URL from the environment or .env.local. Safe to run again: rows already in the
 * stored form are left alone. A number that is not a phone number, or that would collide with
 * another account's, is reported by user id and left for a person to sort out.
 * Prints user ids and counts only, never the numbers.
 */
import { eq, isNotNull } from 'drizzle-orm';
import { connect } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { env } from '@/lib/env';
import { normalizePhone } from '@/lib/server/users';

async function main() {
  try {
    process.loadEnvFile('.env.local');
  } catch {
    // no .env.local: the environment must hold DATABASE_URL
  }
  const apply = process.argv.includes('--apply');

  const { db, pool } = connect(env.DATABASE_URL, 1);
  try {
    const rows = await db.select({ id: users.id, phone: users.phone }).from(users).where(isNotNull(users.phone));

    // who holds each stored form once everything is normalised
    const owner = new Map<string, number>();
    for (const row of rows) {
      const n = normalizePhone(row.phone ?? '');
      if (n && n === row.phone) owner.set(n, row.id);
    }

    let same = 0;
    const changes: { id: number; phone: string }[] = [];
    const invalid: number[] = [];
    const clashes: number[] = [];
    for (const row of rows) {
      const n = normalizePhone(row.phone ?? '');
      if (n === row.phone) {
        same++;
      } else if (!n) {
        invalid.push(row.id);
      } else if (owner.has(n) && owner.get(n) !== row.id) {
        clashes.push(row.id);
      } else {
        owner.set(n, row.id);
        changes.push({ id: row.id, phone: n });
      }
    }

    if (apply) {
      for (const change of changes) {
        await db.update(users).set({ phone: change.phone }).where(eq(users.id, change.id));
      }
    }

    console.log(`${rows.length} users with a phone: ${same} already in the stored form.`);
    console.log(
      changes.length
        ? `${apply ? 'Changed' : 'Would change'} ${changes.length}: user ${changes.map((c) => c.id).join(', ')}.`
        : 'Nothing to change.',
    );
    if (invalid.length) console.log(`Not a phone number, left as is: user ${invalid.join(', ')}.`);
    if (clashes.length) console.log(`Same number as another account, left as is: user ${clashes.join(', ')}.`);
    if (!apply && changes.length) console.log('Run again with --apply to make the change.');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
