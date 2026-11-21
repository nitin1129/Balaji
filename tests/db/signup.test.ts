import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { activityLog, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { SignupError, normalizePhone, signUpCustomer, verifyLogin } from '@/lib/server/users';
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

describe('normalizePhone', () => {
  it('keeps the 10 digits of an Indian mobile, however it was typed', () => {
    for (const typed of ['9840012345', '98400 12345', '98400-12345', '(98400) 12.345', '+91 98400 12345', '+919840012345', '919840012345', '09840012345']) {
      expect(normalizePhone(typed)).toBe('9840012345');
    }
  });

  it('keeps other countries in E.164 form', () => {
    expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(normalizePhone('+1 (415) 555-0100')).toBe('+14155550100');
  });

  it('gives null for anything that is not a phone number', () => {
    for (const bad of ['', '12345', '5840012345', '+91 5840012345', '+91 98400 1234', '98400123456', '+12', '+0123456789', '98400abcde', '+44 20 7946 0958 0000 1']) {
      expect(normalizePhone(bad)).toBeNull();
    }
  });
});

describe('signUpCustomer', () => {
  it('creates an active customer who can then sign in', async () => {
    const id = await signUpCustomer(asha, db);
    expect(id).toBeGreaterThan(0);
    await expect(verifyLogin('asha@example.com', asha.password, db)).resolves.toEqual({
      id,
      role: 'customer',
      name: 'Asha Rao',
      busId: null,
      sessionVersion: 0,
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

  it('treats every way of writing an Indian mobile as one number', async () => {
    const id = await signUpCustomer({ ...asha, phone: '+91 98400 12345' }, db);
    const [row] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, id));
    expect(row.phone).toBe('9840012345');
    const error = await signupError(signUpCustomer({ ...asha, phone: '09840012345', email: 'other@example.com' }, db));
    expect(error.message).toBe('That phone number already has an account');
    for (const typed of ['9840012345', '+919840012345', '919840012345', '09840012345', '98400-12345']) {
      await expect(verifyLogin(typed, asha.password, db)).resolves.toMatchObject({ id, role: 'customer' });
    }
  });

  it('refuses numbers that are not mobile numbers, with a readable message', async () => {
    for (const phone of ['12345', '5840012345', '+91 5840012345', '+91 98400 1234', '98400123456', '+12']) {
      const error = await signupError(signUpCustomer({ ...asha, phone }, db));
      expect(error.field).toBe('phone');
      expect(error.message).toBe('Enter a 10-digit mobile number');
    }
    await expect(db.select().from(users)).resolves.toHaveLength(0);
  });

  it('stores an international number in E.164 form', async () => {
    const id = await signUpCustomer({ ...asha, phone: '+44 20 7946 0958' }, db);
    const [row] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, id));
    expect(row.phone).toBe('+442079460958');
    await expect(verifyLogin('+44 (20) 7946-0958', asha.password, db)).resolves.toMatchObject({ id });
  });

  it('never creates anything but a customer', async () => {
    const id = await signUpCustomer({ ...asha, role: 'admin' } as typeof asha, db);
    const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, id));
    expect(row.role).toBe('customer');
  });
});
