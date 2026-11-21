import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { getSessionUser, hashPassword, verifyLogin } from '@/lib/server/users';
import {
  StaffError,
  activeAdminCount,
  busChoices,
  createStaff,
  getStaff,
  listStaff,
  resetStaffPassword,
  setStaffStatus,
  updateStaff,
} from '@/lib/server/staff';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function addBus(code: string) {
  const [res] = await db.insert(buses).values({ code, name: `Bus ${code}`, amenities: [] });
  return Number(res.insertId);
}

/** The admin who makes the changes in these tests. */
async function addAdmin(name = 'Owner', email = 'owner@bustickets.local') {
  const [res] = await db
    .insert(users)
    .values({ role: 'admin', name, email, passwordHash: await hashPassword('owner pass phrase'), status: 'active' });
  return Number(res.insertId);
}

const SURESH = { role: 'conductor' as const, name: 'Suresh', phone: '98400 12345', password: 'conductor pass 1' };

describe('createStaff', () => {
  it('creates a conductor for bus_101, listed with the bus code', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const id = await createStaff({ ...SURESH, busId }, owner, db);

    const list = await listStaff({}, db);
    expect(list.map((s) => s.name)).toEqual(['Owner', 'Suresh']);
    const suresh = list.find((s) => s.id === id);
    expect(suresh).toMatchObject({
      role: 'conductor',
      name: 'Suresh',
      phone: '9840012345',
      email: null,
      busId,
      busCode: 'bus_101',
      status: 'active',
      canEditUpi: false,
      lastSignInAt: null,
    });

    // the person who made it, and never the password
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'create_staff'));
    expect(log).toMatchObject({ userId: owner, entity: 'user', entityId: id });
    expect(JSON.stringify(log.data)).not.toContain('conductor pass 1');

    // and they can sign in with the phone, however it is typed
    await expect(verifyLogin('+91 98400 12345', 'conductor pass 1', db)).resolves.toMatchObject({ id, role: 'conductor', busId });
  });

  it('refuses a second active conductor for the same bus, naming the one it has', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    await createStaff({ ...SURESH, busId }, owner, db);
    await expect(
      createStaff({ role: 'conductor', name: 'Ravi', phone: '9123456780', password: 'another pass 1', busId }, owner, db),
    ).rejects.toThrow('Bus 101 already has a conductor: Suresh');
  });

  it('lets a bus take a new conductor once the old one is disabled', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const suresh = await createStaff({ ...SURESH, busId }, owner, db);
    await setStaffStatus(suresh, 'disabled', owner, db);
    const ravi = await createStaff({ role: 'conductor', name: 'Ravi', phone: '9123456780', password: 'another pass 1', busId }, owner, db);
    expect(ravi).toBeGreaterThan(0);
    // and the old one cannot come back while the bus has someone
    await expect(setStaffStatus(suresh, 'active', owner, db)).rejects.toThrow('Bus 101 already has a conductor: Ravi');
  });

  it('asks conductors for a phone number and a bus', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    await expect(
      createStaff({ role: 'conductor', name: 'Suresh', email: 'suresh@x.com', password: 'conductor pass 1', busId }, owner, db),
    ).rejects.toThrow('Conductors need a phone number');
    await expect(createStaff({ ...SURESH }, owner, db)).rejects.toThrow('Choose the bus they work on');
  });

  it('refuses a phone number someone already has, typed another way, naming them', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    await createStaff({ ...SURESH, busId }, owner, db);
    const error = await createStaff(
      { role: 'team', name: 'Meena', phone: '+91 9840012345', password: 'team pass phrase' },
      owner,
      db,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StaffError);
    expect((error as StaffError).message).toBe('That phone number already belongs to Suresh (Conductor)');
    expect((error as StaffError).fields).toEqual({ phone: 'That phone number already belongs to Suresh (Conductor)' });
  });

  it('refuses an email someone already has, whatever its case', async () => {
    const owner = await addAdmin();
    await expect(
      createStaff({ role: 'team', name: 'Meena', email: ' OWNER@bustickets.local ', password: 'team pass phrase' }, owner, db),
    ).rejects.toThrow('That email already belongs to Owner (Admin)');
  });

  it('keeps "may edit UPI IDs" for a ticket team member', async () => {
    const owner = await addAdmin();
    const id = await createStaff(
      { role: 'team', name: 'Meena', email: 'Meena@BusTickets.local', password: 'team pass phrase', canEditUpi: true },
      owner,
      db,
    );
    await expect(getStaff(id, db)).resolves.toMatchObject({
      role: 'team',
      name: 'Meena',
      email: 'meena@bustickets.local',
      phone: null,
      busId: null,
      canEditUpi: true,
    });
  });

  it('gives only the ticket team the UPI switch, and only conductors a bus', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const id = await createStaff(
      { role: 'admin', name: 'Manager', email: 'manager@x.com', password: 'manager pass 1', canEditUpi: true, busId },
      owner,
      db,
    );
    await expect(getStaff(id, db)).resolves.toMatchObject({ canEditUpi: false, busId: null });
  });

  it('refuses customers and agents', async () => {
    const owner = await addAdmin();
    for (const role of ['customer', 'agent']) {
      await expect(
        createStaff(
          // a form can send anything
          { role: role as 'admin', name: 'Someone', email: `${role}@x.com`, password: 'some pass phrase' },
          owner,
          db,
        ),
      ).rejects.toThrow('Choose conductor, ticket team or admin');
    }
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it('says everything that needs fixing at once', async () => {
    const owner = await addAdmin();
    const error = (await createStaff({ role: 'team', name: '  ', phone: '12345', email: 'not an email', password: 'short' }, owner, db).catch(
      (e: unknown) => e,
    )) as StaffError;
    expect(error).toBeInstanceOf(StaffError);
    expect(error.fields).toEqual({
      name: 'Type their name',
      phone: 'Enter a 10-digit mobile number',
      email: 'Type an email address, like name@example.com',
      password: 'Use at least 10 characters',
    });
  });

  it('needs a phone or an email to sign in with', async () => {
    const owner = await addAdmin();
    await expect(createStaff({ role: 'team', name: 'Meena', password: 'team pass phrase' }, owner, db)).rejects.toThrow(
      'Add a phone number or an email to sign in with',
    );
  });
});

describe('listStaff', () => {
  it('filters by role and finds people by name, phone or email, leaving customers out', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    await createStaff({ ...SURESH, busId }, owner, db);
    await createStaff({ role: 'team', name: 'Meena', email: 'meena@x.com', password: 'team pass phrase' }, owner, db);
    await db.insert(users).values({ role: 'customer', name: 'Asha', email: 'asha@x.com' });

    const names = async (filter: Parameters<typeof listStaff>[0]) => (await listStaff(filter, db)).map((s) => s.name);
    await expect(names({})).resolves.toEqual(['Meena', 'Owner', 'Suresh']);
    await expect(names({ role: 'conductor' })).resolves.toEqual(['Suresh']);
    await expect(names({ role: 'team' })).resolves.toEqual(['Meena']);
    await expect(names({ q: 'sur' })).resolves.toEqual(['Suresh']);
    await expect(names({ q: '98400 123' })).resolves.toEqual(['Suresh']);
    await expect(names({ q: 'MEENA@' })).resolves.toEqual(['Meena']);
    await expect(names({ q: 'asha' })).resolves.toEqual([]);
    await expect(names({ q: '%' })).resolves.toEqual([]);
  });

  it('shows the last sign-in from the activity log', async () => {
    const owner = await addAdmin();
    const at = new Date('2026-11-21T16:00:00Z');
    await db.insert(activityLog).values([
      { userId: owner, action: 'sign_in', entity: 'user', entityId: owner, createdAt: new Date('2026-11-20T10:00:00Z') },
      { userId: owner, action: 'sign_in', entity: 'user', entityId: owner, createdAt: at },
    ]);
    const [me] = await listStaff({}, db);
    expect(me.lastSignInAt?.toISOString()).toBe(at.toISOString());
  });
});

describe('updateStaff', () => {
  it('changes the details but never the role, and logs what changed', async () => {
    const owner = await addAdmin();
    const bus1 = await addBus('bus_101');
    const bus2 = await addBus('bus_102');
    const id = await createStaff({ ...SURESH, busId: bus1 }, owner, db);
    await updateStaff(id, { name: 'Suresh Kumar', phone: '9840012345', email: 'suresh@x.com', busId: bus2 }, owner, db);
    await expect(getStaff(id, db)).resolves.toMatchObject({
      role: 'conductor',
      name: 'Suresh Kumar',
      email: 'suresh@x.com',
      busId: bus2,
      busCode: 'bus_102',
    });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'update_staff'));
    expect(log).toMatchObject({ userId: owner, entityId: id });
  });

  it('refuses another person’s phone number but keeps their own', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    await createStaff({ ...SURESH, busId }, owner, db);
    const meena = await createStaff({ role: 'team', name: 'Meena', phone: '9123456780', password: 'team pass phrase' }, owner, db);
    await expect(updateStaff(meena, { name: 'Meena', phone: '09840012345' }, owner, db)).rejects.toThrow(
      'That phone number already belongs to Suresh (Conductor)',
    );
    await expect(updateStaff(meena, { name: 'Meena R', phone: '91234 56780', canEditUpi: true }, owner, db)).resolves.toBeUndefined();
    await expect(getStaff(meena, db)).resolves.toMatchObject({ name: 'Meena R', canEditUpi: true });
  });
});

describe('resetStaffPassword', () => {
  it('lets them sign in with the new password and not the old one', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const id = await createStaff({ ...SURESH, busId }, owner, db);
    await resetStaffPassword(id, 'a brand new pass', owner, db);
    await expect(verifyLogin('9840012345', 'a brand new pass', db)).resolves.toMatchObject({ id });
    await expect(verifyLogin('9840012345', 'conductor pass 1', db)).resolves.toBeNull();

    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'reset_password'));
    expect(log).toMatchObject({ userId: owner, entityId: id });
    expect(JSON.stringify(log.data)).not.toContain('a brand new pass');
  });

  it('refuses a short password', async () => {
    const owner = await addAdmin();
    await expect(resetStaffPassword(owner, 'short', owner, db)).rejects.toThrow('Use at least 10 characters');
  });
});

describe('setStaffStatus', () => {
  it('disables a conductor, who can no longer sign in, and turns them back on', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const id = await createStaff({ ...SURESH, busId }, owner, db);
    await setStaffStatus(id, 'disabled', owner, db);
    await expect(verifyLogin('9840012345', 'conductor pass 1', db)).resolves.toBeNull();
    await setStaffStatus(id, 'active', owner, db);
    await expect(verifyLogin('9840012345', 'conductor pass 1', db)).resolves.toMatchObject({ id });
    const actions = (await db.select().from(activityLog)).map((r) => r.action);
    expect(actions).toEqual(['create_staff', 'disable_staff', 'enable_staff']);
  });

  it("won't let an admin disable their own account", async () => {
    const owner = await addAdmin();
    await addAdmin('Manager', 'manager@x.com');
    await expect(setStaffStatus(owner, 'disabled', owner, db)).rejects.toThrow("You can't disable your own account");
  });

  it('keeps at least one active admin', async () => {
    const owner = await addAdmin();
    // someone who is not an admin themselves, e.g. a script
    await expect(setStaffStatus(owner, 'disabled', owner + 100, db)).rejects.toThrow('There must be at least one active admin');
  });

  it('refuses to touch customers', async () => {
    const owner = await addAdmin();
    const [res] = await db.insert(users).values({ role: 'customer', name: 'Asha', email: 'asha@x.com' });
    await expect(setStaffStatus(Number(res.insertId), 'disabled', owner, db)).rejects.toThrow('No staff account with that id');
  });
});

describe('busChoices', () => {
  it('lists every bus with its active conductor', async () => {
    const owner = await addAdmin();
    const bus1 = await addBus('bus_101');
    const bus2 = await addBus('bus_102');
    const id = await createStaff({ ...SURESH, busId: bus1 }, owner, db);
    await expect(busChoices(db)).resolves.toEqual([
      { id: bus1, code: 'bus_101', name: 'Bus bus_101', conductor: { id, name: 'Suresh' } },
      { id: bus2, code: 'bus_102', name: 'Bus bus_102', conductor: null },
    ]);
  });
});

describe('activeAdminCount', () => {
  it('counts only admins who can sign in', async () => {
    const owner = await addAdmin();
    const other = await addAdmin('Manager', 'manager@x.com');
    await expect(activeAdminCount(db)).resolves.toBe(2);
    await setStaffStatus(other, 'disabled', owner, db);
    await expect(activeAdminCount(db)).resolves.toBe(1);
  });
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('one active conductor per bus, under concurrent changes', () => {
  it('sees a conductor another admin added while this change waited for the bus', async () => {
    const owner = await addAdmin();
    const bus1 = await addBus('bus_101');
    const bus2 = await addBus('bus_102');
    const ravi = await createStaff({ role: 'conductor', name: 'Ravi', phone: '9123456780', password: 'another pass 1', busId: bus2 }, owner, db);

    // another admin's save holds bus_101 (on its own connection) and adds Suresh to it
    let moving: Promise<string> | undefined;
    await db.transaction(async (tx) => {
      await tx.select({ id: buses.id }).from(buses).where(eq(buses.id, bus1)).for('update');
      // meanwhile, on another connection, Ravi is being moved to bus_101: it reads, then waits for the bus
      moving = updateStaff(ravi, { name: 'Ravi', phone: '9123456780', busId: bus1 }, owner, db).then(
        () => 'saved',
        (e: unknown) => (e as Error).message,
      );
      await sleep(500);
      await tx.insert(users).values({ role: 'conductor', name: 'Suresh', phone: '9840012345', busId: bus1, status: 'active' });
    });

    await expect(moving).resolves.toBe('Bus 101 already has a conductor: Suresh');
    const onBus1 = await db.select({ id: users.id }).from(users).where(eq(users.busId, bus1));
    expect(onBus1).toHaveLength(1);
  });
});

describe('sessions after a password reset or disabling', () => {
  it('ends the sessions signed in with the old password, and a new sign-in works', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const id = await createStaff({ ...SURESH, busId }, owner, db);

    const before = await verifyLogin('9840012345', 'conductor pass 1', db);
    expect(before?.sessionVersion).toBe(0);
    await expect(getSessionUser(id, before!.sessionVersion, db)).resolves.toMatchObject({ id, role: 'conductor' });

    await resetStaffPassword(id, 'a brand new pass', owner, db);
    await expect(getSessionUser(id, before!.sessionVersion, db)).resolves.toBeNull();

    const after = await verifyLogin('9840012345', 'a brand new pass', db);
    expect(after?.sessionVersion).toBe(1);
    await expect(getSessionUser(id, after!.sessionVersion, db)).resolves.toMatchObject({ id, role: 'conductor', busId });
  });

  it('ends their sessions when the account is disabled, for good after it is enabled again', async () => {
    const owner = await addAdmin();
    const busId = await addBus('bus_101');
    const id = await createStaff({ ...SURESH, busId }, owner, db);
    const before = await verifyLogin('9840012345', 'conductor pass 1', db);
    await setStaffStatus(id, 'disabled', owner, db);
    await setStaffStatus(id, 'active', owner, db);
    // the old session stays ended; signing in again starts a new one
    await expect(getSessionUser(id, before!.sessionVersion, db)).resolves.toBeNull();
    const again = await verifyLogin('9840012345', 'conductor pass 1', db);
    await expect(getSessionUser(id, again!.sessionVersion, db)).resolves.toMatchObject({ id });
  });

  it('keeps sessions from before session versions existed (version 0) working', async () => {
    const owner = await addAdmin();
    await expect(getSessionUser(owner, 0, db)).resolves.toMatchObject({ id: owner, role: 'admin' });
  });
});
