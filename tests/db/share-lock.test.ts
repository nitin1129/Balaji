import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { routes } from '@/lib/db/schema';
import { mariaDbShareLock, type Db } from '@/lib/db/client';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* Production runs on MariaDB, which refuses MySQL 8's `FOR SHARE`. Every connection swaps it for
   `LOCK IN SHARE MODE`, which both accept. */

describe('mariaDbShareLock', () => {
  it('swaps the lock clause Drizzle writes', () => {
    expect(mariaDbShareLock('select `id` from `routes` where `id` = ? for share')).toBe(
      'select `id` from `routes` where `id` = ? lock in share mode',
    );
  });

  it('leaves other statements alone', () => {
    const update = 'select `id` from `buses` where `id` = ? for update';
    expect(mariaDbShareLock(update)).toBe(update);
    expect(mariaDbShareLock('select `forshare` from `t`')).toBe('select `forshare` from `t`');
  });
});

describe('a shared lock through the app connection', () => {
  let db: Db;

  beforeEach(async () => {
    db = await getTestDb();
    await resetTestDb(db);
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('swaps the clause in what the connection really sends', async () => {
    // the app never puts these words in SQL text itself; here they show the swap happening on the wire
    const [rows] = (await db.execute(sql.raw("select 'held for share' as said"))) as unknown as [{ said: string }[]];
    expect(rows[0].said).toBe('held lock in share mode');
  });

  it('runs inside a transaction and reads the row', async () => {
    const [{ id: insertId }] = await db.insert(routes).values({ name: 'Chennai to Madurai' }).$returningId();
    const rows = await db.transaction(async (tx) =>
      tx.select({ id: routes.id }).from(routes).where(eq(routes.id, insertId)).for('share'),
    );
    expect(rows).toEqual([{ id: insertId }]);
  });
});
