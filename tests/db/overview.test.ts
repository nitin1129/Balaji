import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { activityLog, buses, busPhotos, fares, routes, schedules, seatLegs, seats, stops, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { fleetList, getOverview, recentActivity, upcomingDepartures } from '@/lib/server/overview';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const NOW = new Date('2026-11-21T06:30:00Z'); // noon in India
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function addUser(name: string, role: 'admin' | 'team' | 'conductor' | 'customer' = 'admin', status: 'active' | 'disabled' = 'active') {
  const [res] = await db.insert(users).values({ role, name, status, email: `${name.toLowerCase().replace(/\s+/g, '.')}@x.com` });
  return Number(res.insertId);
}

async function addBus(code: string, isActive = true) {
  const [res] = await db.insert(buses).values({ code, name: `Bus ${code}`, amenities: [], isActive });
  return Number(res.insertId);
}

/** bus_101 as the owner describes it: 8 sleepers (4 lower, 4 upper) + 20 seats. */
async function addBus101Layout(busId: number) {
  const rows: (typeof seats.$inferInsert)[] = [];
  for (let i = 0; i < 4; i++) rows.push({ busId, label: `L${i + 1}`, kind: 'sleeper', deck: 'lower', row: i * 2, col: 0 });
  for (let i = 0; i < 4; i++) rows.push({ busId, label: `U${i + 1}`, kind: 'sleeper', deck: 'upper', row: i * 2, col: 0 });
  // the seats sit on the lower deck behind the berths (a berth is two rows long)
  for (let i = 0; i < 20; i++) rows.push({ busId, label: `S${i + 1}`, kind: 'seater', deck: 'lower', row: 8 + Math.floor(i / 4), col: i % 4 });
  await db.insert(seats).values(rows);
}

async function addRoute(name: string, stopCount: number) {
  const [res] = await db.insert(routes).values({ name });
  const routeId = Number(res.insertId);
  for (let seq = 0; seq < stopCount; seq++) {
    await db.insert(stops).values({ routeId, seq, city: `City ${seq}`, point: `Stand ${seq}`, minutesFromStart: seq * 120 });
  }
  return routeId;
}

async function addTrip(busId: number, routeId: number, departAt: Date, status: 'scheduled' | 'cancelled' = 'scheduled') {
  const [res] = await db.insert(trips).values({ busId, routeId, departAt, status });
  return Number(res.insertId);
}

describe('getOverview', () => {
  it('is all zeros with nothing set up yet', async () => {
    await expect(getOverview(NOW, db)).resolves.toEqual({
      busesInService: 0,
      seats: { total: 0, sleepers: 0, seaters: 0 },
      routes: 0,
      tripsNext7Days: 0,
      setup: { bus: false, layout: false, route: false, fares: false, trips: false },
      staff: { conductors: 0, team: 0 },
    });
  });

  it('counts a bus with its 28 seats (8 sleepers, 20 seaters) and ticks the first two steps', async () => {
    const busId = await addBus('bus_101');
    await addBus101Layout(busId);
    const o = await getOverview(NOW, db);
    expect(o.busesInService).toBe(1);
    expect(o.seats).toEqual({ total: 28, sleepers: 8, seaters: 20 });
    expect(o.setup).toEqual({ bus: true, layout: true, route: false, fares: false, trips: false });
  });

  it('leaves a bus taken out of service out of the fleet figures, but it still counts as added', async () => {
    const busId = await addBus('bus_102', false);
    await addBus101Layout(busId);
    const o = await getOverview(NOW, db);
    expect(o.busesInService).toBe(0);
    expect(o.seats.total).toBe(0);
    expect(o.setup.bus).toBe(true);
    expect(o.setup.layout).toBe(true);
  });

  it('only counts a route once it has at least two stops', async () => {
    await addRoute('Chennai to Madurai', 1);
    let o = await getOverview(NOW, db);
    expect(o.routes).toBe(1);
    expect(o.setup.route).toBe(false);
    await addRoute('Chennai to Trichy', 2);
    o = await getOverview(NOW, db);
    expect(o.routes).toBe(2);
    expect(o.setup.route).toBe(true);
  });

  it('ticks fares once a fare exists, and counts only scheduled trips in the next 7 days', async () => {
    const busId = await addBus('bus_101');
    const routeId = await addRoute('Chennai to Madurai', 3);
    await db.insert(fares).values({ routeId, fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 90000 });
    await addTrip(busId, routeId, new Date(NOW.getTime() - HOUR)); // already left
    await addTrip(busId, routeId, new Date(NOW.getTime() + 2 * HOUR));
    await addTrip(busId, routeId, new Date(NOW.getTime() + 3 * DAY));
    await addTrip(busId, routeId, new Date(NOW.getTime() + 4 * DAY), 'cancelled');
    await addTrip(busId, routeId, new Date(NOW.getTime() + 8 * DAY)); // beyond the week
    const o = await getOverview(NOW, db);
    expect(o.tripsNext7Days).toBe(2);
    expect(o.setup.fares).toBe(true);
    expect(o.setup.trips).toBe(true);
  });

  it('ticks trips when a schedule exists, even before its trips are made', async () => {
    const busId = await addBus('bus_101');
    const routeId = await addRoute('Chennai to Madurai', 2);
    await db.insert(schedules).values({ busId, routeId, departTime: '21:30', weekdays: 127, dateFrom: '2026-11-21', dateTo: '2026-12-31' });
    expect((await getOverview(NOW, db)).setup.trips).toBe(true);
  });

  it('counts active conductors and ticket team only', async () => {
    await addUser('Suresh', 'conductor');
    await addUser('Old Conductor', 'conductor', 'disabled');
    await addUser('Meena', 'team');
    await addUser('Asha', 'customer');
    expect((await getOverview(NOW, db)).staff).toEqual({ conductors: 1, team: 1 });
  });
});

describe('fleetList', () => {
  it('lists each bus with its layout counts, cover photo and photo count', async () => {
    const busId = await addBus('bus_101');
    await addBus101Layout(busId);
    await db.insert(busPhotos).values([
      { busId, path: 'bus-photos/b.jpg', sort: 1 },
      { busId, path: 'bus-photos/a.jpg', sort: 0 },
    ]);
    await addBus('bus_102', false);
    await expect(fleetList(db)).resolves.toEqual([
      { id: busId, code: 'bus_101', name: 'Bus bus_101', isActive: true, sleepersLower: 4, sleepersUpper: 4, seaters: 20, photo: 'bus-photos/a.jpg', photos: 2 },
      { id: expect.any(Number), code: 'bus_102', name: 'Bus bus_102', isActive: false, sleepersLower: 0, sleepersUpper: 0, seaters: 0, photo: null, photos: 0 },
    ]);
  });
});

describe('upcomingDepartures', () => {
  it('lists the next scheduled trips in time order with the seats still free', async () => {
    const busId = await addBus('bus_101');
    await addBus101Layout(busId);
    const routeId = await addRoute('Chennai to Madurai', 3);
    const later = await addTrip(busId, routeId, new Date(NOW.getTime() + DAY));
    const soon = await addTrip(busId, routeId, new Date(NOW.getTime() + 2 * HOUR));
    await addTrip(busId, routeId, new Date(NOW.getTime() - HOUR));
    await addTrip(busId, routeId, new Date(NOW.getTime() + 5 * HOUR), 'cancelled');

    const [s1, s2] = await db.select({ id: seats.id }).from(seats).limit(2);
    await db.insert(seatLegs).values([
      { tripId: soon, seatId: s1.id, fromSeq: 0, toSeq: 2, kind: 'booked' },
      { tripId: soon, seatId: s1.id, fromSeq: 0, toSeq: 1, kind: 'booked' }, // same seat twice counts once
      { tripId: soon, seatId: s2.id, fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: new Date(NOW.getTime() - 60_000) }, // hold ran out
    ]);

    const list = await upcomingDepartures(NOW, 5, db);
    expect(list.map((t) => t.id)).toEqual([soon, later]);
    expect(list[0]).toEqual({
      id: soon,
      departAt: new Date(NOW.getTime() + 2 * HOUR),
      busCode: 'bus_101',
      routeName: 'Chennai to Madurai',
      driverName: null,
      seatsTotal: 28,
      seatsFree: 27,
    });
    expect(list[1].seatsFree).toBe(28);
  });

  it('is empty with no trips', async () => {
    await expect(upcomingDepartures(NOW, 5, db)).resolves.toEqual([]);
  });
});

describe('recentActivity', () => {
  it('says what happened in plain words, with the name of who did it', async () => {
    const userId = await addUser('Dev Admin');
    const busId = await addBus('bus_101');
    await db.insert(activityLog).values({ userId, action: 'save_layout', entity: 'bus', entityId: busId, data: { seats: 28 } });
    const [entry] = await recentActivity(10, db);
    expect(entry.who).toBe('Dev Admin');
    expect(entry.text).toBe('saved the seat layout of bus_101');
    expect(entry.at).toBeInstanceOf(Date);
  });

  it('words a customer’s enquiry sent and cancelled, with their name, the seats and the bus', async () => {
    const userId = await addUser('Meena R', 'customer');
    await db.insert(activityLog).values({ userId, action: 'send_enquiry', entity: 'enquiry', entityId: 12, data: { seatCount: 2, busCode: 'bus_101' } });
    await db.insert(activityLog).values({ userId, action: 'cancel_enquiry', entity: 'enquiry', entityId: 12, data: JSON.stringify({ seatCount: 1, busCode: 'bus_101' }) });
    await db.insert(activityLog).values({ userId, action: 'send_enquiry', entity: 'enquiry', entityId: 13, data: null });
    const list = await recentActivity(10, db);
    expect(list.map((e) => [e.who, e.text])).toEqual([
      ['Meena R', 'sent an enquiry'],
      ['Meena R', 'cancelled their enquiry for 1 seat on bus_101'],
      ['Meena R', 'sent an enquiry for 2 seats on bus_101'],
    ]);
  });

  it('says how many enquiries closed with a cancelled trip or a bus taken out of service', async () => {
    const userId = await addUser('Dev Admin');
    const busId = await addBus('bus_101');
    const t0 = new Date('2026-11-21T05:00:00Z').getTime();
    const departAt = '2026-11-25T16:00:00.000Z';
    await db.insert(activityLog).values([
      { userId, action: 'cancel_trip', entity: 'trip', entityId: 5, data: { busCode: 'bus_101', departAt, closedEnquiries: 0 }, createdAt: new Date(t0) },
      { userId, action: 'cancel_trip', entity: 'trip', entityId: 6, data: { busCode: 'bus_101', departAt, closedEnquiries: 1 }, createdAt: new Date(t0 + 60_000) },
      { userId, action: 'update_bus', entity: 'bus', entityId: busId, data: { isActive: false, closedEnquiries: 3 }, createdAt: new Date(t0 + 120_000) },
    ]);
    expect((await recentActivity(10, db)).map((e) => e.text)).toEqual([
      'updated the details of bus_101 and closed 3 enquiries',
      'cancelled the bus_101 trip at 9:30 PM on Wed, 25 Nov and closed 1 enquiry',
      'cancelled the bus_101 trip at 9:30 PM on Wed, 25 Nov',
    ]);
  });

  it('reads data kept as a JSON string (MariaDB), e.g. the code of a bus that is gone', async () => {
    const userId = await addUser('Dev Admin');
    await db.insert(activityLog).values({
      userId,
      action: 'delete_bus',
      entity: 'bus',
      entityId: 99,
      data: JSON.stringify({ code: 'bus_old', name: 'Old bus' }),
    });
    const [entry] = await recentActivity(10, db);
    expect(entry.text).toBe('deleted bus_old');
  });

  it('words every bus and sign-in action, newest first, and falls back for unknown ones', async () => {
    const userId = await addUser('Dev Admin');
    const busId = await addBus('bus_101');
    const t0 = new Date('2026-11-21T05:00:00Z').getTime();
    const actions: [string, string, number | null][] = [
      ['sign_in', 'user', userId],
      ['sign_up', 'user', userId],
      ['create_bus', 'bus', busId],
      ['update_bus', 'bus', busId],
      ['add_photo', 'bus', busId],
      ['remove_photo', 'bus', busId],
      ['reorder_photos', 'bus', busId],
      ['archive_route', 'route', 4],
    ];
    await db.insert(activityLog).values(
      actions.map(([action, entity, entityId], i) => ({ userId, action, entity, entityId, createdAt: new Date(t0 + i * 60_000) })),
    );
    const texts = (await recentActivity(10, db)).map((e) => e.text);
    expect(texts).toEqual([
      'made a change to route 4',
      'reordered the photos of bus_101',
      'removed a photo from bus_101',
      'added a photo to bus_101',
      'updated the details of bus_101',
      'added bus_101',
      'created their account',
      'signed in',
    ]);
  });

  it('words the staff account changes, naming the person and their role', async () => {
    const userId = await addUser('Dev Admin');
    const t0 = new Date('2026-11-21T05:00:00Z').getTime();
    const actions: [string, number, Record<string, string>][] = [
      ['create_staff', 50, { name: 'Suresh', role: 'conductor' }],
      ['create_staff', 51, { name: 'Meena', role: 'team' }],
      ['create_staff', 52, { name: 'Anita', role: 'admin' }],
      ['update_staff', 50, { name: 'Suresh', role: 'conductor' }],
      ['reset_password', 50, { name: 'Suresh', role: 'conductor' }],
      ['disable_staff', 50, { name: 'Suresh', role: 'conductor' }],
      ['enable_staff', 50, { name: 'Suresh', role: 'conductor' }],
      ['reset_password', userId, { name: 'Dev Admin', role: 'admin' }],
      ['update_staff', userId, { name: 'Dev Admin', role: 'admin' }],
    ];
    await db.insert(activityLog).values(
      actions.map(([action, entityId, data], i) => ({ userId, action, entity: 'user', entityId, data, createdAt: new Date(t0 + i * 60_000) })),
    );
    const texts = (await recentActivity(10, db)).map((e) => e.text);
    expect(texts).toEqual([
      'updated their own details',
      'reset their own password',
      'enabled Suresh’s account again',
      'disabled Suresh’s account',
      'reset Suresh’s password',
      'updated Suresh’s details',
      'added Anita as an admin',
      'added Meena to the ticket team',
      'added Suresh as a conductor',
    ]);
  });

  it('words the crew changes, naming the driver or cleaner', async () => {
    const userId = await addUser('Dev Admin');
    const t0 = new Date('2026-11-21T05:00:00Z').getTime();
    const actions: [string, number, Record<string, unknown>][] = [
      ['create_crew', 7, { name: 'Ravi', role: 'driver' }],
      ['create_crew', 8, { name: 'Selvi', role: 'cleaner' }],
      ['update_crew', 7, { name: 'Ravi', role: 'driver', changed: ['phone'] }],
      ['disable_crew', 7, { name: 'Ravi', role: 'driver' }],
      ['enable_crew', 8, { name: 'Selvi', role: 'cleaner' }],
    ];
    await db.insert(activityLog).values(
      actions.map(([action, entityId, data], i) => ({ userId, action, entity: 'crew', entityId, data, createdAt: new Date(t0 + i * 60_000) })),
    );
    const texts = (await recentActivity(10, db)).map((e) => e.text);
    expect(texts).toEqual([
      'enabled cleaner Selvi again',
      'disabled driver Ravi',
      'updated driver Ravi’s details',
      'added Selvi as a cleaner',
      'added Ravi as a driver',
    ]);
  });

  it('words the route changes, naming the route', async () => {
    const userId = await addUser('Dev Admin');
    const t0 = new Date('2026-11-21T05:00:00Z').getTime();
    const actions: [string, number, Record<string, unknown>][] = [
      ['create_route', 3, { name: 'Chennai to Madurai', stops: 3 }],
      ['update_route', 3, { name: 'Chennai to Madurai', changed: ['stops'], isActive: true }],
      ['update_route', 3, { name: 'Chennai to Madurai', changed: ['isActive'], isActive: false }],
      ['update_route', 3, { name: 'Chennai to Madurai', changed: ['isActive'], isActive: true }],
    ];
    await db.insert(activityLog).values(
      actions.map(([action, entityId, data], i) => ({ userId, action, entity: 'route', entityId, data, createdAt: new Date(t0 + i * 60_000) })),
    );
    const texts = (await recentActivity(10, db)).map((e) => e.text);
    expect(texts).toEqual([
      'put the route Chennai to Madurai back in use',
      'took the route Chennai to Madurai out of use',
      'updated the route Chennai to Madurai',
      'added the route Chennai to Madurai',
    ]);
  });

  it('keeps to the limit and names a removed person plainly', async () => {
    await db.insert(activityLog).values([
      { userId: null, action: 'sign_in', entity: 'user', entityId: null },
      { userId: 1234, action: 'sign_in', entity: 'user', entityId: 1234 },
    ]);
    const list = await recentActivity(1, db);
    expect(list).toHaveLength(1);
    expect(list[0].who).toBe('Someone');
  });

  it('survives data that is not valid JSON', async () => {
    const userId = await addUser('Dev Admin');
    await db.insert(activityLog).values({ userId, action: 'delete_bus', entity: 'bus', entityId: 7, data: 'not json {' });
    const [entry] = await recentActivity(10, db);
    expect(entry.text).toBe('deleted bus 7');
  });
});
