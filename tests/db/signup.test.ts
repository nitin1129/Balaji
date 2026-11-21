import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { activityLog, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { SignupError, signUpCustomer, verifyLogin } from '@/lib/server/users';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const asha = { name: 'Asha Rao', phone: '9840012345', email: 'asha@example.com', password: 'a long password' };

/** The SignupError a call throws, so a test can check its message and field together. */
async function signupError(promise: Promise<unknown>): Promise<SignupError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SignupError) return error;
    throw error;
  }
  throw new Error('expected a SignupError, but the sign-up went through');
}

describe('signUpCustomer', () => {
  it('creates an active customer who can then sign in', async () => {
    const id = await signUpCustomer(asha, db);
    expect(id).toBeGreaterThan(0);
    await expect(verifyLogin('asha@example.com', asha.password, db)).resolves.toEqual({
      id,
      role: 'customer',
      name: 'Asha Rao',
      busId: null,
    });
    await expect(verifyLogin('98400 12345', asha.password, db)).resolves.toMatchObject({ id, role: 'customer' });
  });

  it('stores the phone normalised, the email lower-cased and trimmed, and a bcrypt hash at cost 10', async () => {
    const id = await signUpCustomer({ name: '  Asha Rao ', phone: '98400-12345', email: '  Asha@Example.COM ', password: asha.password }, db);
    const [row] = await db.select().from(users).where(eq(users.id, id));
    expect(row).toMatchObject({ role: 'customer', status: 'active', name: 'Asha Rao', phone: '9840012345', email: 'asha@example.com', busId: null });
    expect(row.passwordHash).not.toBe(asha.password);
    expect(bcrypt.getRounds(row.passwordHash ?? '')).toBe(10);
  });

  it('logs the sign-up against the new account', async () => {
    const id = await signUpCustomer(asha, db);
    const rows = await db.select().from(activityLog);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: id, action: 'sign_up', entity: 'user', entityId: id });
  });

  it('refuses a phone number that already has an account, however it is spaced', async () => {
    await signUpCustomer(asha, db);
    const error = await signupError(signUpCustomer({ ...asha, phone: '98400 12345', email: 'other@example.com' }, db));
    expect(error.message).toBe('That phone number already has an account');
    expect(error.field).toBe('phone');
  });

  it('refuses an email that already has an account, whatever its case', async () => {
    await signUpCustomer({ ...asha, email: 'a@x.com' }, db);
    const error = await signupError(signUpCustomer({ ...asha, phone: '9840099999', email: 'A@X.com' }, db));
    expect(error.message).toBe('That email already has an account');
    expect(error.field).toBe('email');
  });

  it('refuses a password under 10 characters', async () => {
    const error = await signupError(signUpCustomer({ ...asha, password: 'short pw' }, db));
    expect(error.message).toBe('Use at least 10 characters');
    expect(error.field).toBe('password');
    await expect(db.select().from(users)).resolves.toHaveLength(0);
  });

  it('refuses a missing name, a phone that is not a phone and an email that is not an email', async () => {
    expect((await signupError(signUpCustomer({ ...asha, name: '   ' }, db))).field).toBe('name');
    expect((await signupError(signUpCustomer({ ...asha, phone: '12345' }, db))).field).toBe('phone');
    expect((await signupError(signUpCustomer({ ...asha, phone: '98400abcde' }, db))).field).toBe('phone');
    expect((await signupError(signUpCustomer({ ...asha, email: 'asha.example.com' }, db))).field).toBe('email');
    await expect(db.select().from(users)).resolves.toHaveLength(0);
  });

  it('never creates anything but a customer', async () => {
    const id = await signUpCustomer({ ...asha, role: 'admin' } as typeof asha, db);
    const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, id));
    expect(row.role).toBe('customer');
  });
});
