/*
 * The four starting accounts for a new site: one admin, one conductor, one travel agent (approved,
 * ready to sign in) and one customer.
 *
 *   npm run seed:starter
 *
 * Every password is made up fresh and printed once, here, and nowhere else: write them down, then
 * change them after the first sign-in. An account that already exists (the same email or phone) is
 * left exactly as it is, so running this twice is safe.
 *
 * Uses DATABASE_URL from the environment, or else from .env.local. To fill the live database from
 * this computer, set it in the terminal first (it wins over .env.local):
 *   $env:DATABASE_URL = "mysql://USER:PASSWORD@HOST:3306/DATABASE"
 *
 * Any detail can be changed with a flag, e.g. --admin-email owner@example.com --conductor-phone 98xxxxxxxx
 */
import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { eq, or } from 'drizzle-orm';
import { connect, type Db } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { normalizePhone } from '@/lib/domain/contact';
import { normalizeEmail, signUpCustomer, upsertAdmin } from '@/lib/server/users';
import { approveAgent, signUpAgent } from '@/lib/server/agents';
import { createStaff } from '@/lib/server/staff';

/** 14 characters from a set with no look-alikes (no 0/O, 1/l/I), so they can be read out and typed. */
function newPassword(): string {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 14; i++) out += chars[randomInt(chars.length)];
  return out;
}

async function existing(db: Db, email: string | null, phone: string | null) {
  const n = email ? normalizeEmail(email) : null;
  const p = phone ? normalizePhone(phone) : null;
  const where = [n ? eq(users.email, n) : undefined, p ? eq(users.phone, p) : undefined].filter((x) => x !== undefined);
  if (where.length === 0) return null;
  const [row] = await db.select({ id: users.id, role: users.role }).from(users).where(or(...where)).limit(1);
  return row ?? null;
}

async function main() {
  try {
    process.loadEnvFile('.env.local');
  } catch {
    // no .env.local: DATABASE_URL must be in the environment
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Set it in the terminal or in .env.local.');
    process.exitCode = 1;
    return;
  }

  const { values: v } = parseArgs({
    options: {
      'admin-name': { type: 'string', default: 'Admin' },
      'admin-email': { type: 'string', default: 'admin@shrijaibalaji.com' },
      'conductor-name': { type: 'string', default: 'Conductor' },
      'conductor-phone': { type: 'string', default: '9000000001' },
      'agent-name': { type: 'string', default: 'Agent' },
      'agent-phone': { type: 'string', default: '9000000002' },
      'agent-email': { type: 'string', default: 'agent@shrijaibalaji.com' },
      'agent-city': { type: 'string', default: 'Chennai' },
      'customer-name': { type: 'string', default: 'Customer' },
      'customer-phone': { type: 'string', default: '9000000003' },
      'customer-email': { type: 'string', default: 'user@shrijaibalaji.com' },
    },
  });

  const { db, pool } = connect(url, 1);
  const made: { role: string; login: string; password: string }[] = [];
  const kept: string[] = [];
  try {
    // the admin first: the others are logged as made by them
    let adminId: number;
    const admin = await existing(db, v['admin-email']!, null);
    if (admin) {
      if (admin.role !== 'admin') throw new Error(`${v['admin-email']} already belongs to a ${admin.role} account.`);
      adminId = admin.id;
      kept.push(`Admin ${v['admin-email']}`);
    } else {
      const password = newPassword();
      adminId = (await upsertAdmin({ email: v['admin-email']!, password, name: v['admin-name']! }, db)).id;
      made.push({ role: 'Admin', login: normalizeEmail(v['admin-email']!), password });
    }

    if (await existing(db, null, v['conductor-phone']!)) kept.push(`Conductor ${v['conductor-phone']}`);
    else {
      const password = newPassword();
      await createStaff({ role: 'conductor', name: v['conductor-name']!, phone: v['conductor-phone']!, password }, adminId, db);
      made.push({ role: 'Conductor', login: normalizePhone(v['conductor-phone']!)!, password });
    }

    if (await existing(db, v['agent-email']!, v['agent-phone']!)) kept.push(`Agent ${v['agent-email']}`);
    else {
      const password = newPassword();
      const id = await signUpAgent({ name: v['agent-name']!, phone: v['agent-phone']!, email: v['agent-email']!, password, city: v['agent-city']! }, db);
      await approveAgent(id, { verifiedByCall: true }, adminId, db);
      made.push({ role: 'Agent', login: normalizeEmail(v['agent-email']!), password });
    }

    if (await existing(db, v['customer-email']!, v['customer-phone']!)) kept.push(`Customer ${v['customer-email']}`);
    else {
      const password = newPassword();
      await signUpCustomer({ name: v['customer-name']!, phone: v['customer-phone']!, email: v['customer-email']!, password }, db);
      made.push({ role: 'Customer', login: normalizeEmail(v['customer-email']!), password });
    }
  } finally {
    await pool.end();
  }

  if (made.length) {
    console.log('\nNew accounts. Write these passwords down now: they are not shown again.\n');
    for (const m of made) console.log(`  ${m.role.padEnd(10)} ${m.login.padEnd(28)} ${m.password}`);
    console.log('\nSign in at /login, then change each password.');
  }
  if (kept.length) console.log(`\nAlready there, left unchanged: ${kept.join(', ')}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
