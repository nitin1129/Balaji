import { createPool, type Pool } from 'mysql2/promise';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import * as schema from './schema';
import { env } from '@/lib/env';

export type Db = MySql2Database<typeof schema>;
/** The handle inside `db.transaction(async (tx) => ...)`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Either one: server functions take this so they can run inside a caller's transaction. */
export type DbOrTx = Db | Tx;

/**
 * Open a pooled connection. Every connection is pinned to UTC, so DATETIME
 * and TIMESTAMP values round-trip as UTC whatever the server's own zone is.
 */
export function connect(url: string, connectionLimit = 10): { db: Db; pool: Pool } {
  const pool = createPool({ uri: url, timezone: 'Z', connectionLimit });
  // the pool is the callback flavour underneath; this hook runs once per new connection
  pool.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return { db: drizzle(pool, { schema, mode: 'default' }), pool };
}

const globalForDb = globalThis as unknown as { __busTicketsDb?: Db };

let cached: Db | undefined;

/** The app's database. Connects on first use, never at import (Next imports modules during build). */
function getDb(): Db {
  if (cached) return cached;
  if (process.env.NODE_ENV !== 'production' && globalForDb.__busTicketsDb) {
    cached = globalForDb.__busTicketsDb;
    return cached;
  }
  cached = connect(env.DATABASE_URL).db;
  if (process.env.NODE_ENV !== 'production') globalForDb.__busTicketsDb = cached;
  return cached;
}

export const db = new Proxy({} as Db, {
  get: (_target, key) => {
    const real = getDb();
    const value = Reflect.get(real, key, real);
    return typeof value === 'function' ? value.bind(real) : value;
  },
});
