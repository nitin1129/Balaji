import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, crew, routes, schedules, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { parseActivityData } from '@/lib/server/activity';
import { CrewError, createCrew, getCrew, listCrew, setCrewStatus, updateCrew } from '@/lib/server/crew';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function addAdmin() {
  const [res] = await db.insert(users).values({ role: 'admin', name: 'Owner', email: 'owner@bustickets.local', status: 'active' });
  return Number(res.insertId);
}

const RAVI = { role: 'driver' as const, name: '  Ravi   Kumar ', phone: '98400 12345', licenceNo: ' tn01 2019 0001234 ' };

describe('createCrew', () => {
  it('adds a driver with a tidy name, the phone as normalizePhone keeps it and the licence, and logs create_crew', async () => {
    const owner = await addAdmin();
    const id = await createCrew(RAVI, owner, db);
    await expect(getCrew(id, db)).resolves.toMatchObject({
      id,
      role: 'driver',
      name: 'Ravi Kumar',
      phone: '9840012345',
      licenceNo: 'TN01 2019 0001234',
      status: 'active',
    });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'create_crew'));
    expect(log).toMatchObject({ userId: owner, entity: 'crew', entityId: id });
    expect(parseActivityData(log.data)).toEqual({ name: 'Ravi Kumar', role: 'driver' });
  });

  it('adds a cleaner, who never keeps a licence number', async () => {
    const owner = await addAdmin();
    const id = await createCrew({ role: 'cleaner', name: 'Selvi', phone: '+91 91234 56780', licenceNo: 'ABC' }, owner, db);
    await expect(getCrew(id, db)).resolves.toMatchObject({ role: 'cleaner', name: 'Selvi', phone: '9123456780', licenceNo: null });
  });

  it('refuses a phone number another driver has, typed another way, naming them', async () => {
    const owner = await addAdmin();
    await createCrew(RAVI, owner, db);
    const error = await createCrew({ role: 'driver', name: 'Mani', phone: '+91 9840012345' }, owner, db).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CrewError);
    expect((error as CrewError).message).toBe('That phone number already belongs to Ravi Kumar (Driver)');
    expect((error as CrewError).fields).toEqual({ phone: 'That phone number already belongs to Ravi Kumar (Driver)' });
    expect(await db.select().from(crew)).toHaveLength(1);
  });

  it('lets the same person be a driver and a cleaner: phones are unique per role', async () => {
    const owner = await addAdmin();
    await createCrew(RAVI, owner, db);
    const id = await createCrew({ role: 'cleaner', name: 'Ravi Kumar', phone: '09840012345' }, owner, db);
    expect(id).toBeGreaterThan(0);
    await expect(createCrew({ role: 'cleaner', name: 'Kumar', phone: '9840012345' }, owner, db)).rejects.toThrow(
      'That phone number already belongs to Ravi Kumar (Cleaner)',
    );
  });

  it('asks for a name, a real mobile number and a role', async () => {
    const owner = await addAdmin();
    const error = (await createCrew({ role: 'driver', name: '  ', phone: '12345' }, owner, db).catch((e: unknown) => e)) as CrewError;
    expect(error).toBeInstanceOf(CrewError);
    expect(error.fields).toEqual({ name: 'Type their name', phone: 'Enter a 10-digit mobile number' });
    await expect(createCrew({ role: 'driver', name: 'Mani', phone: '' }, owner, db)).rejects.toThrow('Enter a 10-digit mobile number');
    await expect(createCrew({ role: 'conductor' as never, name: 'Mani', phone: '9840012345' }, owner, db)).rejects.toThrow(
      'Choose driver or cleaner',
    );
    expect(await db.select().from(crew)).toHaveLength(0);
  });
});

describe('updateCrew', () => {
  it('changes the details, logs update_crew with what changed, and logs nothing when nothing did', async () => {
    const owner = await addAdmin();
    const id = await createCrew(RAVI, owner, db);
    await updateCrew(id, { name: 'Ravi K', phone: '98400 12345', licenceNo: '' }, owner, db);
    await expect(getCrew(id, db)).resolves.toMatchObject({ name: 'Ravi K', phone: '9840012345', licenceNo: null, role: 'driver' });
    await updateCrew(id, { name: 'Ravi K', phone: '9840012345' }, owner, db);
    const logs = await db.select().from(activityLog).where(eq(activityLog.action, 'update_crew'));
    expect(logs).toHaveLength(1);
    expect(parseActivityData(logs[0].data)).toEqual({ name: 'Ravi K', role: 'driver', changed: ['name', 'licenceNo'] });
  });

  it('refuses a phone another of the same role has, but keeps their own', async () => {
    const owner = await addAdmin();
    const ravi = await createCrew(RAVI, owner, db);
    await createCrew({ role: 'driver', name: 'Mani', phone: '9123456780' }, owner, db);
    await expect(updateCrew(ravi, { name: 'Ravi Kumar', phone: '91234 56780' }, owner, db)).rejects.toThrow(
      'That phone number already belongs to Mani (Driver)',
    );
    await expect(updateCrew(999, { name: 'X', phone: '9123456780' }, owner, db)).rejects.toThrow('No crew member with that id');
  });
});

describe('setCrewStatus', () => {
  it('disables and enables again, logging each change once', async () => {
    const owner = await addAdmin();
    const id = await createCrew(RAVI, owner, db);
    await setCrewStatus(id, 'disabled', owner, db);
    await setCrewStatus(id, 'disabled', owner, db);
    expect((await getCrew(id, db))!.status).toBe('disabled');
    await setCrewStatus(id, 'active', owner, db);
    expect((await getCrew(id, db))!.status).toBe('active');
    const actions = (await db.select().from(activityLog)).map((l) => l.action);
    expect(actions).toEqual(['create_crew', 'disable_crew', 'enable_crew']);
    await expect(setCrewStatus(id, 'gone' as never, owner, db)).rejects.toThrow('Choose active or disabled');
  });
});

describe('listCrew', () => {
  it('lists A to Z and filters by role, status and a search on name or phone', async () => {
    const owner = await addAdmin();
    await createCrew({ role: 'driver', name: 'Selvam', phone: '9840011111' }, owner, db);
    const ravi = await createCrew(RAVI, owner, db);
    await createCrew({ role: 'cleaner', name: 'Anbu', phone: '9840022222' }, owner, db);
    await setCrewStatus(ravi, 'disabled', owner, db);

    expect((await listCrew({}, db)).map((c) => c.name)).toEqual(['Anbu', 'Ravi Kumar', 'Selvam']);
    expect((await listCrew({ role: 'driver' }, db)).map((c) => c.name)).toEqual(['Ravi Kumar', 'Selvam']);
    expect((await listCrew({ role: 'cleaner' }, db)).map((c) => c.name)).toEqual(['Anbu']);
    expect((await listCrew({ status: 'active' }, db)).map((c) => c.name)).toEqual(['Anbu', 'Selvam']);
    expect((await listCrew({ status: 'disabled' }, db)).map((c) => c.name)).toEqual(['Ravi Kumar']);
    expect((await listCrew({ q: 'rav' }, db)).map((c) => c.name)).toEqual(['Ravi Kumar']);
    expect((await listCrew({ q: '98400 222' }, db)).map((c) => c.name)).toEqual(['Anbu']);
    expect((await listCrew({ q: '50%' }, db)).map((c) => c.name)).toEqual([]);
    expect((await listCrew({ role: 'driver', q: 'sel' }, db)).map((c) => c.name)).toEqual(['Selvam']);
  });
});

describe('crew on schedules and trips', () => {
  it('keeps a driver, conductor and optional cleaner on a schedule and a trip, and a crew member in use cannot be deleted', async () => {
    const owner = await addAdmin();
    const driver = await createCrew(RAVI, owner, db);
    const cleaner = await createCrew({ role: 'cleaner', name: 'Selvi', phone: '9123456780' }, owner, db);
    const [c] = await db.insert(users).values({ role: 'conductor', name: 'Suresh', phone: '9840099999', status: 'active' });
    const conductor = Number(c.insertId);
    const [b] = await db.insert(buses).values({ code: 'bus_101', name: 'Bus 101', amenities: [] });
    const [r] = await db.insert(routes).values({ name: 'Chennai to Madurai' });
    const busId = Number(b.insertId);
    const routeId = Number(r.insertId);
    const [s] = await db.insert(schedules).values({
      busId,
      routeId,
      departTime: '21:30',
      weekdays: 127,
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      driverId: driver,
      conductorId: conductor,
    });
    await db.insert(trips).values({
      scheduleId: Number(s.insertId),
      busId,
      routeId,
      departAt: new Date('2026-12-01T16:00:00Z'),
      driverId: driver,
      conductorId: conductor,
      cleanerId: cleaner,
    });
    const [schedule] = await db.select().from(schedules);
    expect(schedule).toMatchObject({ driverId: driver, conductorId: conductor, cleanerId: null });
    const [trip] = await db.select().from(trips);
    expect(trip).toMatchObject({ driverId: driver, conductorId: conductor, cleanerId: cleaner });
    await expect(db.delete(crew).where(eq(crew.id, cleaner))).rejects.toThrow();
  });
});
