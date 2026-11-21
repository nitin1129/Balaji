import { describe, expect, it } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import { safeError } from '@/lib/server/log';

const HASH = '$2b$10$abcdefghijklmnopqrstuuJ0fLqHk1Yy8gq0b2x6cQyW1bE5mCq9e';

/** What mysql2 throws: an Error with the server's code and message. */
function mysqlError(code: string, errno: number, sqlMessage: string) {
  return Object.assign(new Error(sqlMessage), { code, errno, sqlState: 'HY000', sqlMessage });
}

describe('safeError', () => {
  it('keeps the database error codes but never the query or its values', () => {
    const cause = mysqlError('ER_LOCK_WAIT_TIMEOUT', 1205, 'Lock wait timeout exceeded; try restarting transaction');
    const error = new DrizzleQueryError('insert into `users` (`password_hash`) values (?)', [HASH], cause);
    const safe = safeError(error);
    const text = JSON.stringify(safe);
    expect(text).not.toContain(HASH);
    expect(text).not.toContain('insert into');
    expect(text).not.toContain('params');
    expect(safe).toEqual([
      { name: 'DrizzleQueryError' },
      { name: 'Error', code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205, sqlState: 'HY000', sqlMessage: 'Lock wait timeout exceeded; try restarting transaction' },
    ]);
  });

  it('keeps the message of an ordinary error, without its own extra fields', () => {
    const error = Object.assign(new TypeError('Cannot read properties of undefined'), { params: [HASH] });
    expect(safeError(error)).toEqual([{ name: 'TypeError' }]);
    expect(safeError(new RangeError('Out of range'))).toEqual([{ name: 'RangeError', message: 'Out of range' }]);
  });

  it('copes with things that are not errors', () => {
    expect(safeError('boom')).toEqual([{ name: 'string' }]);
    expect(safeError(null)).toEqual([{ name: 'null' }]);
  });
});
