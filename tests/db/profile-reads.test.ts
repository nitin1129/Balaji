import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, crew, routes, seats, stops, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { logActivity } from '@/lib/server/activity';
import { activityFor } from '@/lib/server/overview';
import { createSingleTrip, cancelTrip, upcomingTrips } from '@/lib/server/trips';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* The two reads behind the profile pages: what happened to one person, bus or route (the
   activity timeline), and the trips still to come for a bus, a driver, a conductor or a cleaner. */

let db: Db;
let admin: number;
let bus: number;
let otherBus: number;
let route: number;
let ravi: number;
let selvam: number;
let mani: number;
let suresh: number;
let murugan: number;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  const [a] = await db.insert(users).values({ role: 'admin', name: 'Owner', email: 'owner@bustickets.local', status: 'active' });
  admin = Number(a.insertId);
  const addBus = async (code: string) => {
    const [res] = await db.insert(buses).values({ code, name: `Bus ${code}`, amenities: [], isActive: true });
    const id = Number(res.insertId);
    await db.insert(seats).values({ busId: id, label: 'S1', kind: 'seater', deck: 'lower', row: 0, col: 0 });
    return id;
  };
  bus = await addBus('bus_101');
  otherBus = await addBus('bus_102');
  const [r] = await db.insert(routes).values({ name: 'Chennai to Vellore', isActive: true });
  route = Number(r.insertId);
  await db.insert(stops).values([
    { routeId: route, seq: 0, city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
    { routeId: route, seq: 1, city: 'Vellore', point: 'New stand', minutesFromStart: 180 },
  ]);
  const addCrew = async (role: 'driver' | 'cleaner', name: string, phone: string) =>
    Number((await db.insert(crew).values({ role, name, phone, status: 'active' }))[0].insertId);
  ravi = await addCrew('driver', 'Ravi Kumar', '9840034561');
  selvam = await addCrew('driver', 'Selvam P', '9840034562');
  mani = await addCrew('cleaner', 'Mani S', '9840034571');
  const addStaff = async (name: string, phone: string) =>
    Number((await db.insert(users).values({ role: 'conductor', name, phone, status: 'active' }))[0].insertId);
  suresh = await addStaff('Suresh', '9840012345');
  murugan = await addStaff('Murugan K', '9840023451');
});

afterAll(async () => {
  await closeTestDb();
});

describe('activityFor', () => {
  it('lists what happened to one thing, newest first, in the overview’s words, and nothing about others', async () => {
    await logActivity(admin, 'create_crew', 'crew', ravi, { name: 'Ravi Kumar', role: 'driver' }, db);
    await logActivity(admin, 'create_crew', 'crew', selvam, { name: 'Selvam P', role: 'driver' }, db);
    await logActivity(admin, 'add_document', 'crew', ravi, { name: 'Ravi Kumar', role: 'driver', type: 'licence' }, db);
    await logActivity(admin, 'update_bus', 'bus', ravi, { code: 'bus_x' }, db); // same id, another kind of thing
    // the same second: newest is the later id
    const entries = await activityFor('crew', ravi, 10, db);
    expect(entries.map((e) => e.text)).toEqual([
      'added the driving licence to driver Ravi Kumar’s file',
      'added Ravi Kumar as a driver',
    ]);
    expect(entries[0]).toMatchObject({ who: 'Owner', action: 'add_document' });
    expect(entries[0].at).toBeInstanceOf(Date);
  });

  it('keeps to the limit and names a bus by its code', async () => {
    for (let i = 0; i < 4; i++) await logActivity(admin, 'update_bus', 'bus', bus, { changed: ['name'] }, db);
    const entries = await activityFor('bus', bus, 3, db);
    expect(entries).toHaveLength(3);
    expect(entries[0].text).toBe('updated the details of bus_101');
  });

  it('leaves out the actions asked (sign-ins on a staff timeline), still filling the limit', async () => {
    await logActivity(admin, 'create_staff', 'user', suresh, { name: 'Suresh', role: 'conductor' }, db);
    for (let i = 0; i < 5; i++) await logActivity(suresh, 'sign_in', 'user', suresh, undefined, db);
    const entries = await activityFor('user', suresh, 3, db, { exclude: ['sign_in'] });
    expect(entries.map((e) => e.action)).toEqual(['create_staff']);
    expect((await activityFor('user', suresh, 3, db)).map((e) => e.action)).toEqual(['sign_in', 'sign_in', 'sign_in']);
  });

  it('says "their account" when someone changed their own, and is empty for a bad id', async () => {
    await logActivity(suresh, 'update_staff', 'user', suresh, { name: 'Suresh' }, db);
    expect((await activityFor('user', suresh, 5, db))[0]).toMatchObject({ who: 'Suresh', text: 'updated their own details' });
    expect(await activityFor('user', 0, 5, db)).toEqual([]);
    expect(await activityFor('user', -3, 5, db)).toEqual([]);
  });
});

describe('activityFor a crew member', () => {
  it('keeps looking at a document on their timeline (the overview leaves it out)', async () => {
    await logActivity(admin, 'add_document', 'crew', ravi, { name: 'Ravi Kumar', role: 'driver', type: 'aadhaar' }, db);
    await logActivity(admin, 'view_document', 'crew', ravi, { name: 'Ravi Kumar', role: 'driver', type: 'aadhaar', what: 'number' }, db);
    const entries = await activityFor('crew', ravi, 10, db);
    expect(entries.map((e) => e.action)).toEqual(['view_document', 'add_document']);
    expect(entries[0].text).toBe('looked at the Aadhaar in driver Ravi Kumar’s file');
  });
});

describe('upcomingTrips', () => {
  const at = (iso: string) => new Date(iso);
  const one = (over: Partial<Parameters<typeof createSingleTrip>[0]> = {}) =>
    createSingleTrip({ busId: bus, routeId: route, istDate: '2099-03-02', departTime: '07:00', driverId: ravi, conductorId: suresh, cleanerId: mani, ...over }, admin, db);

  it('gives a bus’s trips still to come (one on the way counts), soonest first, without cancelled ones', async () => {
    await one({ departTime: '07:00' }); // 01:30Z to 04:30Z
    const later = await one({ departTime: '12:00' });
    const cancelled = await one({ departTime: '18:00' });
    await cancelTrip(cancelled.tripId, admin, db);
    await one({ busId: otherBus, driverId: selvam, conductorId: murugan, cleanerId: null });

    // 03:00Z: the 7:00 AM trip is on the road until 04:30Z
    const list = await upcomingTrips({ busId: bus }, { now: at('2099-03-02T03:00:00Z'), limit: 5 }, db);
    expect(list.map((t) => [t.departAt.toISOString(), t.busCode, t.fromCity, t.toCity, t.onTheWay])).toEqual([
      ['2099-03-02T01:30:00.000Z', 'bus_101', 'Chennai', 'Vellore', true],
      ['2099-03-02T06:30:00.000Z', 'bus_101', 'Chennai', 'Vellore', false],
    ]);
    expect(list[1].id).toBe(later.tripId);
    // has it left? judged at the given moment, not the real clock (these trips are in 2099)
    expect(list.map((t) => t.isPast)).toEqual([true, false]);
    expect(list[0].arriveAt.toISOString()).toBe('2099-03-02T04:30:00.000Z');
    expect(list[0].conductor?.name).toBe('Suresh');

    // once it has arrived it is gone
    const after = await upcomingTrips({ busId: bus }, { now: at('2099-03-02T05:00:00Z'), limit: 5 }, db);
    expect(after.map((t) => t.id)).toEqual([later.tripId]);
  });

  it('finds a driver’s, a conductor’s and a cleaner’s trips on any bus, and keeps to the limit', async () => {
    await one({ departTime: '07:00' });
    await one({ busId: otherBus, departTime: '13:00', driverId: ravi, conductorId: murugan, cleanerId: null });
    await one({ departTime: '20:00', driverId: selvam, conductorId: suresh, cleanerId: mani });
    const now = at('2099-03-01T00:00:00Z');

    expect((await upcomingTrips({ driverId: ravi }, { now, limit: 10 }, db)).map((t) => t.busCode)).toEqual(['bus_101', 'bus_102']);
    expect((await upcomingTrips({ conductorId: suresh }, { now, limit: 10 }, db)).map((t) => t.departAt.toISOString())).toEqual([
      '2099-03-02T01:30:00.000Z',
      '2099-03-02T14:30:00.000Z',
    ]);
    expect((await upcomingTrips({ cleanerId: mani }, { now, limit: 1 }, db))).toHaveLength(1);
    expect(await upcomingTrips({ cleanerId: 0 }, { now, limit: 5 }, db)).toEqual([]);
    expect(await upcomingTrips({ driverId: selvam }, { now: at('2099-03-03T00:00:00Z'), limit: 5 }, db)).toEqual([]);
  });

  it('reads only: nothing is written', async () => {
    await one();
    const before = (await db.select().from(activityLog)).length;
    await upcomingTrips({ busId: bus }, { now: at('2099-03-01T00:00:00Z'), limit: 5 }, db);
    expect((await db.select().from(activityLog)).length).toBe(before);
    expect((await db.select().from(trips).where(eq(trips.busId, bus))).length).toBe(1);
  });
});
