import path from 'node:path';
import type { Pool } from 'mysql2/promise';
import { getTableName, is, sql } from 'drizzle-orm';
import { MySqlTable } from 'drizzle-orm/mysql-core';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import * as schema from '@/lib/db/schema';
import { connect, type Db } from '@/lib/db/client';

let pool: Pool | undefined;
let ready: Promise<Db> | undefined;

/** Where a MySQL url points: host, port and database name, compared without the password. */
function target(url: string): { where: string; database: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid mysql:// url.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  const where = `${parsed.hostname.toLowerCase()}:${parsed.port || '3306'}/${database.toLowerCase()}`;
  return { where, database };
}

/**
 * The tests empty every table, so one mis-pasted url would wipe a real database.
 * Refuse unless the test url names its own database, and that database's name says "test".
 */
export function assertSafeTestUrl(testUrl: string | undefined, appUrl: string | undefined): string {
  if (!testUrl) {
    throw new Error('TEST_DATABASE_URL is not set. Add it to .env.local (a throwaway database the tests may empty).');
  }
  const test = target(testUrl);
  if (appUrl && (testUrl === appUrl || test.where === target(appUrl).where)) {
    throw new Error('TEST_DATABASE_URL is the same as DATABASE_URL. The tests empty every table; give them their own database.');
  }
  if (!test.database.toLowerCase().includes('test')) {
    throw new Error(
      `TEST_DATABASE_URL points at "${test.database}". The tests empty every table, so the database name must contain "test".`,
    );
  }
  return testUrl;
}

/** Connect to TEST_DATABASE_URL and bring it up to date, once per process. */
export function getTestDb(): Promise<Db> {
  ready ??= (async () => {
    const url = assertSafeTestUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
    const conn = connect(url, 4);
    pool = conn.pool;
    try {
      await migrate(conn.db, { migrationsFolder: path.resolve(process.cwd(), 'drizzle') });
    } catch (error) {
      // forget the failed attempt so the next call starts clean, and let the process exit
      ready = undefined;
      pool = undefined;
      await conn.pool.end().catch(() => {});
      throw error;
    }
    return conn.db;
  })();
  return ready;
}

/** Empty every table. Foreign-key checks are off while truncating, on a single connection. */
export async function resetTestDb(db: Db): Promise<void> {
  // the same guard again: a caller may have connected some other way
  assertSafeTestUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
    try {
      for (const name of tableNames()) {
        await tx.execute(sql.raw(`TRUNCATE TABLE \`${name}\``));
      }
    } finally {
      // the connection goes back to the pool: never leave it with the checks off
      await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
    }
  });
}

/** Close the test pool so the process can exit. */
export async function closeTestDb(): Promise<void> {
  const p = pool;
  pool = undefined;
  ready = undefined;
  await p?.end();
}

function tableNames(): string[] {
  const names: string[] = [];
  for (const value of Object.values(schema)) {
    if (is(value, MySqlTable)) names.push(getTableName(value));
  }
  return names;
}
