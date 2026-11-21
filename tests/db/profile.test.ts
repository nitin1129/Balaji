import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { getCustomerProfile } from '@/lib/server/users';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function addUser(values: Partial<typeof users.$inferInsert> & Pick<typeof users.$inferInsert, 'role' | 'name'>) {
  const [res] = await db.insert(users).values({ passwordHash: 'x', ...values });
  return Number(res.insertId);
}

describe('getCustomerProfile', () => {
  it('gives a customer their name, phone and email', async () => {
    const id = await addUser({ role: 'customer', name: 'Asha Devi', phone: '9840012345', email: 'asha@example.com' });
    await expect(getCustomerProfile(id, db)).resolves.toEqual({
      name: 'Asha Devi',
      phone: '9840012345',
      email: 'asha@example.com',
    });
  });

  it('gives null for the parts an account does not have', async () => {
    const id = await addUser({ role: 'customer', name: 'No Email', phone: '9840012346' });
    await expect(getCustomerProfile(id, db)).resolves.toEqual({ name: 'No Email', phone: '9840012346', email: null });
  });

  it('is null for staff and agents: this page is only for customers', async () => {
    const admin = await addUser({ role: 'admin', name: 'Ravi', email: 'ravi@example.com' });
    const agent = await addUser({ role: 'agent', name: 'Kumar', phone: '9840012347' });
    await expect(getCustomerProfile(admin, db)).resolves.toBeNull();
    await expect(getCustomerProfile(agent, db)).resolves.toBeNull();
  });

  it('is null for a disabled customer or one that does not exist', async () => {
    const off = await addUser({ role: 'customer', name: 'Off', phone: '9840012348', status: 'disabled' });
    await expect(getCustomerProfile(off, db)).resolves.toBeNull();
    await expect(getCustomerProfile(off + 999, db)).resolves.toBeNull();
  });

  it('is null for an id that cannot be one', async () => {
    await expect(getCustomerProfile(0, db)).resolves.toBeNull();
    await expect(getCustomerProfile(-3, db)).resolves.toBeNull();
    await expect(getCustomerProfile(1.5, db)).resolves.toBeNull();
  });
});
