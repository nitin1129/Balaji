import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { getActiveUser, getSessionUser, hashPassword, upsertAdmin, verifyLogin } from '@/lib/server/users';
import { logActivity, parseActivityData } from '@/lib/server/activity';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

type NewUser = typeof users.$inferInsert;

async function addUser(values: Omit<NewUser, 'passwordHash'> & { password: string }) {
  const { password, ...rest } = values;
  const [res] = await db.insert(users).values({ ...rest, passwordHash: await hashPassword(password) });
  return Number(res.insertId);
}

const admin = {
  role: 'admin' as const,
  name: 'Ravi Kumar',
  email: 'ravi@bustickets.local',
  phone: '9848022338',
  password: 'correct horse battery',
};

describe('verifyLogin', () => {
  it('signs a seeded admin in by email', async () => {
    const id = await addUser(admin);
    await expect(verifyLogin('ravi@bustickets.local', admin.password, db)).resolves.toEqual({
      id,
      role: 'admin',
      name: 'Ravi Kumar',
      busId: null,
      sessionVersion: 0,
    });
  });

  it('signs a seeded admin in by phone', async () => {
    const id = await addUser(admin);
    const user = await verifyLogin('9848022338', admin.password, db);
    expect(user).toEqual({ id, role: 'admin', name: 'Ravi Kumar', busId: null, sessionVersion: 0 });
  });

  it('ignores case and stray spaces in the email, and spacing in the phone', async () => {
    const id = await addUser(admin);
    expect((await verifyLogin('  Ravi@BusTickets.local ', admin.password, db))?.id).toBe(id);
    expect((await verifyLogin('98480 22338', admin.password, db))?.id).toBe(id);
  });

  it('returns null for a wrong password', async () => {
    await addUser(admin);
    await expect(verifyLogin('ravi@bustickets.local', 'wrong password', db)).resolves.toBeNull();
  });

  it('returns null for an unknown email', async () => {
    await expect(verifyLogin('nobody@bustickets.local', admin.password, db)).resolves.toBeNull();
  });

  it('returns null for something that is neither an email nor a phone number', async () => {
    await addUser(admin);
    await expect(verifyLogin('ravi', admin.password, db)).resolves.toBeNull();
    await expect(verifyLogin('12345', admin.password, db)).resolves.toBeNull();
  });

  it('finds a staff phone typed with +91 or a leading 0', async () => {
    const id = await addUser(admin);
    await expect(verifyLogin('+91 98480 22338', admin.password, db)).resolves.toMatchObject({ id });
    await expect(verifyLogin('09848022338', admin.password, db)).resolves.toMatchObject({ id });
  });

  it('returns null for a disabled user, whatever the role', async () => {
    await addUser({ ...admin, status: 'disabled' });
    await expect(verifyLogin('ravi@bustickets.local', admin.password, db)).resolves.toBeNull();
    await addUser({ role: 'customer', name: 'Old', email: 'old@x.com', password: 'a long password', status: 'disabled' });
    await expect(verifyLogin('old@x.com', 'a long password', db)).resolves.toBeNull();
  });

  it('returns null for an agent still waiting for approval', async () => {
    await addUser({ role: 'agent', name: 'Agent', email: 'agent@x.com', password: 'agent pass 12', status: 'pending' });
    await expect(verifyLogin('agent@x.com', 'agent pass 12', db)).resolves.toBeNull();
  });

  it('signs in an active customer and an active agent with their own role', async () => {
    const customer = await addUser({ ...admin, role: 'customer' });
    await expect(verifyLogin('ravi@bustickets.local', admin.password, db)).resolves.toMatchObject({ id: customer, role: 'customer' });
    const agent = await addUser({ role: 'agent', name: 'Agent', phone: '9000000009', password: 'agent pass 12' });
    await expect(verifyLogin('9000000009', 'agent pass 12', db)).resolves.toMatchObject({ id: agent, role: 'agent' });
  });

  it('returns null for an account with no password (a later Google sign-in)', async () => {
    await db.insert(users).values({ role: 'customer', name: 'Google', email: 'g@x.com' });
    await expect(verifyLogin('g@x.com', '', db)).resolves.toBeNull();
    await expect(verifyLogin('g@x.com', 'anything at all', db)).resolves.toBeNull();
  });

  it('signs in a conductor and carries their bus', async () => {
    const [bus] = await db.insert(buses).values({
      code: 'bus_101',
      name: 'Bus 101',
      amenities: [],
      isActive: true,
    });
    const busId = Number(bus.insertId);
    const id = await addUser({ role: 'conductor', name: 'Suresh', phone: '9000000001', busId, password: 'conductor pass 1' });
    await expect(verifyLogin('9000000001', 'conductor pass 1', db)).resolves.toEqual({
      id,
      role: 'conductor',
      name: 'Suresh',
      busId,
      sessionVersion: 0,
    });
  });
});

describe('getActiveUser', () => {
  it('reads an active user fresh from the database, with their role', async () => {
    const id = await addUser(admin);
    await expect(getActiveUser(id, db)).resolves.toEqual({ id, role: 'admin', name: 'Ravi Kumar', busId: null });
    const customer = await addUser({ role: 'customer', name: 'Asha', email: 'asha@x.com', password: 'a long password' });
    await expect(getActiveUser(customer, db)).resolves.toMatchObject({ id: customer, role: 'customer' });
  });

  it('returns null once the account is disabled', async () => {
    const id = await addUser(admin);
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, id));
    await expect(getActiveUser(id, db)).resolves.toBeNull();
  });

  it('sees a role change at once', async () => {
    const id = await addUser(admin);
    await db.update(users).set({ role: 'customer' }).where(eq(users.id, id));
    await expect(getActiveUser(id, db)).resolves.toMatchObject({ role: 'customer' });
  });

  it('returns null for an id that does not exist or is not an id', async () => {
    const id = await addUser(admin);
    await expect(getActiveUser(id + 100, db)).resolves.toBeNull();
    await expect(getActiveUser(0, db)).resolves.toBeNull();
    await expect(getActiveUser(Number.NaN, db)).resolves.toBeNull();
  });
});

describe('upsertAdmin', () => {
  it('creates an admin who can then sign in', async () => {
    const result = await upsertAdmin({ email: 'Owner@BusTickets.local', password: 'a long pass phrase', name: 'Owner' }, db);
    expect(result.created).toBe(true);
    const user = await verifyLogin('owner@bustickets.local', 'a long pass phrase', db);
    expect(user).toMatchObject({ id: result.id, role: 'admin', name: 'Owner' });
  });

  it('updates the password and re-activates an existing admin', async () => {
    const first = await upsertAdmin({ email: 'owner@bustickets.local', password: 'old pass phrase', name: 'Owner' }, db);
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, first.id));
    const second = await upsertAdmin({ email: 'owner@bustickets.local', password: 'new pass phrase', name: 'Owner' }, db);
    expect(second).toEqual({ id: first.id, created: false });
    await expect(verifyLogin('owner@bustickets.local', 'old pass phrase', db)).resolves.toBeNull();
    await expect(verifyLogin('owner@bustickets.local', 'new pass phrase', db)).resolves.toMatchObject({ id: first.id });
  });

  it('signs the old sessions out when it sets a new password', async () => {
    const first = await upsertAdmin({ email: 'owner@bustickets.local', password: 'old pass phrase', name: 'Owner' }, db);
    const before = await verifyLogin('owner@bustickets.local', 'old pass phrase', db);
    await upsertAdmin({ email: 'owner@bustickets.local', password: 'new pass phrase', name: 'Owner' }, db);
    await expect(getSessionUser(first.id, before!.sessionVersion, db)).resolves.toBeNull();
    const after = await verifyLogin('owner@bustickets.local', 'new pass phrase', db);
    await expect(getSessionUser(first.id, after!.sessionVersion, db)).resolves.toMatchObject({ id: first.id, role: 'admin' });
  });

  it('refuses to turn a non-admin account into an admin', async () => {
    await addUser({ ...admin, role: 'team' });
    await expect(
      upsertAdmin({ email: 'ravi@bustickets.local', password: 'some pass phrase', name: 'Ravi' }, db),
    ).rejects.toThrow(/team/);
  });
});

describe('logActivity', () => {
  it('records who did what, with its data', async () => {
    const userId = await addUser(admin);
    await logActivity(userId, 'update', 'bus', 7, { name: 'Bus 7' }, db);
    const rows = await db.select().from(activityLog);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toMatchObject({ userId, action: 'update', entity: 'bus', entityId: 7 });
    // MariaDB keeps json as text, so it may come back as a string
    expect(parseActivityData(row.data)).toEqual({ name: 'Bus 7' });
  });

  it('records an entry with no entity id and no data', async () => {
    const userId = await addUser(admin);
    await logActivity(userId, 'sign_in', 'user', null, undefined, db);
    const [row] = await db.select().from(activityLog);
    expect(row).toMatchObject({ userId, action: 'sign_in', entity: 'user', entityId: null, data: null });
  });
});
