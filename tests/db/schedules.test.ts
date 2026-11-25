import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { activityLog, buses, crew, crewDocuments, schedules, seatLegs, seats, stops, routes, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { scheduleChoices } from '@/lib/server/choices';
import { ScheduleError, createSchedule, getSchedule, listSchedules, updateSchedule, type ScheduleInput } from '@/lib/server/schedules';
import { RouteError, saveRoute } from '@/lib/server/routes';
import { busPlan, cancelTrip, createSingleTrip, listTrips, planWarnings, scheduleWarnings, setTripCrew, tripsAhead, type SingleTripInput } from '@/lib/server/trips';
import { continuityProblems } from '@/lib/domain/plan';
import { recentActivity } from '@/lib/server/overview';
import { createStaff } from '@/lib/server/staff';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

// one hook, so the fleet is only added once the tables are empty
beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  await fleet();
});

afterAll(async () => {
  await closeTestDb();
});

/* ---------- a small fleet ---------- */

async function addAdmin() {
  const [res] = await db.insert(users).values({ role: 'admin', name: 'Owner', email: 'owner@bustickets.local', status: 'active' });
  return Number(res.insertId);
}

async function addBus(code: string, isActive = true) {
  const [res] = await db.insert(buses).values({ code, name: `Bus ${code}`, amenities: [], isActive });
  const busId = Number(res.insertId);
  await db.insert(seats).values([
    { busId, label: 'S1', kind: 'seater', deck: 'lower', row: 0, col: 0 },
    { busId, label: 'S2', kind: 'seater', deck: 'lower', row: 0, col: 1 },
    { busId, label: 'S3', kind: 'seater', deck: 'lower', row: 1, col: 0 },
  ]);
  return busId;
}

/** A route with stops at these minutes from the start (the last is its duration). */
async function addRoute(name: string, minutes: number[] = [0, 300, 510]) {
  const [res] = await db.insert(routes).values({ name, isActive: true });
  const routeId = Number(res.insertId);
  await db.insert(stops).values(minutes.map((m, seq) => ({ routeId, seq, city: `City ${seq}`, point: `Point ${seq}`, minutesFromStart: m })));
  return routeId;
}

async function addCrew(role: 'driver' | 'cleaner', name: string, phone: string, status: 'active' | 'disabled' = 'active') {
  const [res] = await db.insert(crew).values({ role, name, phone, status });
  return Number(res.insertId);
}

async function addStaff(role: 'conductor' | 'team', name: string, phone: string, status: 'active' | 'disabled' = 'active') {
  const [res] = await db.insert(users).values({ role, name, phone, status });
  return Number(res.insertId);
}

let admin: number;
let bus: number;
let chennaiMadurai: number;
let ravi: number;
let selvam: number;
let suresh: number;
let murugan: number;
let mani: number;

async function fleet() {
  admin = await addAdmin();
  bus = await addBus('bus_101');
  chennaiMadurai = await addRoute('Chennai to Madurai'); // 8 h 30 min
  ravi = await addCrew('driver', 'Ravi Kumar', '9840034561');
  selvam = await addCrew('driver', 'Selvam P', '9840034562');
  mani = await addCrew('cleaner', 'Mani S', '9840034571');
  suresh = await addStaff('conductor', 'Suresh', '9840012345');
  murugan = await addStaff('conductor', 'Murugan K', '9840023451');
}

// 2099-03-01 is a Sunday
const WEEK = { dateFrom: '2099-03-01', dateTo: '2099-03-07' };

const daily = (over: Partial<ScheduleInput> = {}): ScheduleInput => ({
  busId: bus,
  routeId: chennaiMadurai,
  departTime: '21:30',
  weekdays: 127,
  ...WEEK,
  driverId: ravi,
  conductorId: suresh,
  cleanerId: null,
  ...over,
});

async function tripsOf(scheduleId: number) {
  return db.select().from(trips).where(eq(trips.scheduleId, scheduleId)).orderBy(asc(trips.departAt));
}

const fieldsOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (error) {
    if (error instanceof ScheduleError) return error.fields;
    throw error;
  }
  throw new Error('expected a ScheduleError');
};

/* ---------- the choices ---------- */

describe('scheduleChoices', () => {
  it('gives each bus all its usual conductors; the first by name is picked first', async () => {
    await db.update(users).set({ busId: bus }).where(eq(users.id, suresh));
    await db.update(users).set({ busId: bus }).where(eq(users.id, murugan));
    const other = await addBus('bus_102');
    const { buses: list } = await scheduleChoices(db);
    expect(list.map((b) => [b.code, b.conductorId, b.conductorNames])).toEqual([
      ['bus_101', murugan, ['Murugan K', 'Suresh']],
      ['bus_102', null, []],
    ]);
    expect(list[1].id).toBe(other);
  });
});

/* ---------- createSchedule ---------- */

describe('createSchedule', () => {
  it('makes a trip for each day at the time in India, with the crew copied on', async () => {
    const result = await createSchedule(daily({ cleanerId: mani }), admin, db);
    expect(result).toMatchObject({ created: 7, skipped: 0 });

    const [saved] = await db.select().from(schedules).where(eq(schedules.id, result.scheduleId));
    expect(saved).toMatchObject({ busId: bus, routeId: chennaiMadurai, departTime: '21:30', weekdays: 127, ...WEEK, driverId: ravi, conductorId: suresh, cleanerId: mani });

    const made = await tripsOf(result.scheduleId);
    expect(made).toHaveLength(7);
    // 21:30 in India is 16:00 UTC
    expect(made[0].departAt).toEqual(new Date('2099-03-01T16:00:00Z'));
    expect(made[6].departAt).toEqual(new Date('2099-03-07T16:00:00Z'));
    for (const t of made) {
      expect(t).toMatchObject({ busId: bus, routeId: chennaiMadurai, status: 'scheduled', driverId: ravi, conductorId: suresh, cleanerId: mani });
    }

    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'create_schedule'));
    expect(log).toMatchObject({ userId: admin, entity: 'schedule', entityId: result.scheduleId });
    const [entry] = await recentActivity(1, db);
    expect(entry.text).toBe('allocated bus_101 to Chennai to Madurai (7 trips)');
  });

  it('run again, makes nothing new and says all 7 were already there', async () => {
    const first = await createSchedule(daily(), admin, db);
    const again = await createSchedule(daily(), admin, db);
    expect(again).toEqual({ scheduleId: first.scheduleId, created: 0, skipped: 7 });
    expect(await db.select().from(schedules)).toHaveLength(1);
    expect(await db.select().from(trips)).toHaveLength(7);
  });

  it('runs only on the days picked: Mon, Wed and Fri over a week is 3 trips', async () => {
    const result = await createSchedule(daily({ weekdays: 2 | 8 | 32 }), admin, db);
    expect(result.created).toBe(3);
    const made = await tripsOf(result.scheduleId);
    expect(made.map((t) => t.departAt.toISOString().slice(0, 10))).toEqual(['2099-03-02', '2099-03-04', '2099-03-06']);
  });

  it('refuses a bus that would be on two trips at once, naming the trip in the way', async () => {
    await createSchedule(daily(), admin, db);
    const short = await addRoute('Madurai to Trichy', [0, 150]);
    // 05:00 on Mon 2 Mar: the Sunday 9:30 PM trip is still on the road until 6:00 AM
    const fields = await fieldsOf(
      createSchedule(daily({ routeId: short, departTime: '05:00', dateFrom: '2099-03-02', dateTo: '2099-03-02', driverId: selvam, conductorId: murugan }), admin, db),
    );
    expect(fields.form).toBe('bus_101 is already on Chennai to Madurai at 9:30 PM on Sun, 1 Mar');
    expect(await db.select().from(schedules)).toHaveLength(1);
    expect(await db.select().from(trips)).toHaveLength(7);

    // 06:30, after it arrives, is fine
    const later = await createSchedule(
      daily({ routeId: short, departTime: '06:30', dateFrom: '2099-03-02', dateTo: '2099-03-02', driverId: selvam, conductorId: murugan }),
      admin,
      db,
    );
    expect(later.created).toBe(1);
  });

  it('checks the crew: an active driver, an active conductor, and a cleaner only if one is given', async () => {
    expect((await fieldsOf(createSchedule(daily({ driverId: mani }), admin, db))).driverId).toBe('Mani S is not a driver');
    const gone = await addCrew('driver', 'Old Driver', '9840099999', 'disabled');
    expect((await fieldsOf(createSchedule(daily({ driverId: gone }), admin, db))).driverId).toBe('Old Driver is disabled');
    expect((await fieldsOf(createSchedule(daily({ driverId: 0 }), admin, db))).driverId).toBe('Choose the driver');

    const team = await addStaff('team', 'Priya', '9840023460');
    expect((await fieldsOf(createSchedule(daily({ conductorId: team }), admin, db))).conductorId).toBe('Priya is not a conductor');
    const left = await addStaff('conductor', 'Left Conductor', '9840088888', 'disabled');
    expect((await fieldsOf(createSchedule(daily({ conductorId: left }), admin, db))).conductorId).toBe('Left Conductor is disabled');

    expect((await fieldsOf(createSchedule(daily({ cleanerId: selvam }), admin, db))).cleanerId).toBe('Selvam P is not a cleaner');
    const result = await createSchedule(daily({ cleanerId: null }), admin, db);
    expect((await tripsOf(result.scheduleId))[0].cleanerId).toBeNull();
  });

  it('refuses a driver whose licence has run out by the first trip, and allows one with no licence on file', async () => {
    await db.insert(crewDocuments).values({ crewId: selvam, type: 'licence', number: 'TN09 1', expiresOn: '2099-02-27' });
    expect((await fieldsOf(createSchedule(daily({ driverId: selvam }), admin, db))).driverId).toBe('Driving licence expired on 27 Feb 2099');
    // Ravi has no licence on file: a warning in the form, not a refusal
    expect((await createSchedule(daily(), admin, db)).created).toBe(7);
  });

  it('refuses more than 180 days, an end before the start, and days that never come up', async () => {
    expect((await fieldsOf(createSchedule(daily({ dateFrom: '2099-01-01', dateTo: '2099-12-31' }), admin, db))).dateTo).toBe(
      'Keep it to 180 days at a time. You can extend it later.',
    );
    expect((await fieldsOf(createSchedule(daily({ dateFrom: '2099-03-07', dateTo: '2099-03-01' }), admin, db))).dateTo).toBe(
      'Make the last day the same as or after the first',
    );
    expect((await fieldsOf(createSchedule(daily({ weekdays: 0 }), admin, db))).weekdays).toBe('Pick at least one day');
    // only Tuesday, but 1 to 2 March is a Sunday and a Monday
    expect((await fieldsOf(createSchedule(daily({ weekdays: 4, dateFrom: '2099-03-01', dateTo: '2099-03-02' }), admin, db))).weekdays).toBe(
      'None of the days picked fall between those dates',
    );
    expect((await fieldsOf(createSchedule(daily({ departTime: '25:00' }), admin, db))).departTime).toBe('Enter the time like 21:30');
    expect(await db.select().from(schedules)).toHaveLength(0);
  });
});

/* ---------- updateSchedule ---------- */

describe('updateSchedule', () => {
  it('changes the crew on the trips still to come only, leaving a trip changed by hand alone', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    // a trip that has already left (kept as it was) and one whose driver was changed by hand
    const [past] = await db
      .insert(trips)
      .values({ scheduleId, busId: bus, routeId: chennaiMadurai, departAt: new Date('2001-01-01T16:00:00Z'), status: 'departed', driverId: ravi, conductorId: suresh });
    const made = await tripsOf(scheduleId);
    const byHand = made.find((t) => t.departAt.toISOString().startsWith('2099-03-03'))!;
    await db.update(trips).set({ driverId: selvam }).where(eq(trips.id, byHand.id));

    const other = await addCrew('driver', 'Anbalagan M', '9840034563');
    await updateSchedule(scheduleId, { departTime: '21:30', dateTo: WEEK.dateTo, driverId: other, conductorId: murugan, cleanerId: mani }, admin, db);

    const after = await tripsOf(scheduleId);
    const pastTrip = after.find((t) => t.id === Number(past.insertId))!;
    expect(pastTrip).toMatchObject({ driverId: ravi, conductorId: suresh, cleanerId: null });
    const hand = after.find((t) => t.id === byHand.id)!;
    expect(hand).toMatchObject({ driverId: selvam, conductorId: murugan, cleanerId: mani });
    const rest = after.filter((t) => t.id !== byHand.id && t.id !== pastTrip.id);
    expect(rest).toHaveLength(6);
    for (const t of rest) expect(t).toMatchObject({ driverId: other, conductorId: murugan, cleanerId: mani });

    expect((await getSchedule(scheduleId, db))!).toMatchObject({ driverId: other, conductorId: murugan, cleanerId: mani });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'update_schedule'));
    expect(log).toMatchObject({ entity: 'schedule', entityId: scheduleId });
  });

  it('moves the trips still to come to a new time, and extending the last day adds trips', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    await updateSchedule(scheduleId, { departTime: '22:00', dateTo: '2099-03-10', driverId: ravi, conductorId: suresh, cleanerId: null }, admin, db);
    const after = await tripsOf(scheduleId);
    expect(after).toHaveLength(10);
    expect(after.every((t) => t.departAt.toISOString().endsWith('T16:30:00.000Z'))).toBe(true);
    expect((await getSchedule(scheduleId, db))!).toMatchObject({ departTime: '22:00', dateTo: '2099-03-10' });
  });

  it('refuses to move a time with bookings, or an end date moved earlier', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    const [first] = await tripsOf(scheduleId);
    const [seat] = await db.select({ id: seats.id }).from(seats).limit(1);
    await db.insert(seatLegs).values({ tripId: first.id, seatId: seat.id, fromSeq: 0, toSeq: 2, kind: 'booked' });

    const base = { dateTo: WEEK.dateTo, driverId: ravi, conductorId: suresh, cleanerId: null };
    const refusal = '1 trip still to come has bookings or seats on hold, so the time can’t change';
    expect((await fieldsOf(updateSchedule(scheduleId, { ...base, departTime: '22:00' }, admin, db))).departTime).toBe(refusal);
    // a request waiting for the conductor (a live leg) pins the time too
    await db.delete(seatLegs);
    await db.insert(seatLegs).values({ tripId: first.id, seatId: seat.id, fromSeq: 0, toSeq: 2, kind: 'request', expiresAt: new Date('2099-12-31T00:00:00Z') });
    expect((await fieldsOf(updateSchedule(scheduleId, { ...base, departTime: '22:00' }, admin, db))).departTime).toBe(refusal);
    expect((await fieldsOf(updateSchedule(scheduleId, { ...base, departTime: '21:30', dateTo: '2099-03-05' }, admin, db))).dateTo).toBe(
      'The last day can only move later. Cancel single trips on the Trips page.',
    );
  });
});

/* ---------- lists ---------- */

describe('listSchedules and listTrips', () => {
  it('lists schedules with their bus, route and crew', async () => {
    const { scheduleId } = await createSchedule(daily({ cleanerId: mani }), admin, db);
    const [row] = await listSchedules(db);
    expect(row).toMatchObject({
      id: scheduleId,
      busCode: 'bus_101',
      routeName: 'Chennai to Madurai',
      departTime: '21:30',
      weekdays: 127,
      driverName: 'Ravi Kumar',
      conductorName: 'Suresh',
      cleanerName: 'Mani S',
      tripsAhead: 7,
    });
  });

  it('lists one India day’s trips with crew and seats, by route or bus', async () => {
    await createSchedule(daily({ cleanerId: mani }), admin, db);
    const other = await addBus('bus_102');
    await createSchedule(daily({ busId: other, departTime: '07:00', driverId: selvam, conductorId: murugan }), admin, db);

    const day = await listTrips({ istDate: '2099-03-02' }, db);
    expect(day.map((t) => [t.busCode, t.departAt.toISOString()])).toEqual([
      ['bus_102', '2099-03-02T01:30:00.000Z'],
      ['bus_101', '2099-03-02T16:00:00.000Z'],
    ]);
    const [, late] = day;
    const [seat] = await db.select({ id: seats.id }).from(seats).where(eq(seats.busId, bus)).limit(1);
    await db.insert(seatLegs).values({ tripId: late.id, seatId: seat.id, fromSeq: 0, toSeq: 2, kind: 'booked' });

    const [t] = await listTrips({ istDate: '2099-03-02', busId: bus }, db);
    expect(t).toMatchObject({
      busCode: 'bus_101',
      routeName: 'Chennai to Madurai',
      status: 'scheduled',
      driver: { id: ravi, name: 'Ravi Kumar' },
      conductor: { id: suresh, name: 'Suresh' },
      cleaner: { id: mani, name: 'Mani S' },
      seatsTotal: 3,
      seatsBooked: 1,
      seatsFree: 2,
    });
    expect(t.arriveAt).toEqual(new Date('2099-03-03T00:30:00Z'));
    expect(await listTrips({ istDate: '2099-03-02', routeId: chennaiMadurai + 99 }, db)).toEqual([]);
  });
});

/* ---------- one trip ---------- */

describe('setTripCrew and cancelTrip', () => {
  it('changes the crew of one trip only', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    const [first, second] = await tripsOf(scheduleId);
    await setTripCrew(first.id, { driverId: selvam, conductorId: murugan, cleanerId: mani }, admin, db);
    const after = await tripsOf(scheduleId);
    expect(after[0]).toMatchObject({ driverId: selvam, conductorId: murugan, cleanerId: mani });
    expect(after[1]).toMatchObject({ id: second.id, driverId: ravi, conductorId: suresh, cleanerId: null });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'set_trip_crew'));
    expect(log).toMatchObject({ entity: 'trip', entityId: first.id });

    expect((await fieldsOf(setTripCrew(first.id, { driverId: mani, conductorId: murugan, cleanerId: null }, admin, db))).driverId).toBe(
      'Mani S is not a driver',
    );
  });

  it('cancels a trip with no bookings, refuses one with bookings, and leaves a cancelled trip’s crew alone', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    const [first, second] = await tripsOf(scheduleId);
    const [seat] = await db.select({ id: seats.id }).from(seats).limit(1);
    await db.insert(seatLegs).values({ tripId: second.id, seatId: seat.id, fromSeq: 0, toSeq: 2, kind: 'booked' });

    expect((await fieldsOf(cancelTrip(second.id, admin, db))).form).toBe('This trip has 1 booked seat, so it can’t be cancelled here');
    await cancelTrip(first.id, admin, db);
    const [row] = await db.select().from(trips).where(eq(trips.id, first.id));
    expect(row.status).toBe('cancelled');
    const [log] = await db.select().from(activityLog).where(and(eq(activityLog.action, 'cancel_trip'), eq(activityLog.entityId, first.id)));
    expect(log).toBeTruthy();

    expect((await fieldsOf(setTripCrew(first.id, { driverId: selvam, conductorId: murugan, cleanerId: null }, admin, db))).form).toBe(
      'This trip is cancelled, so its crew can’t change',
    );
    expect((await fieldsOf(cancelTrip(first.id, admin, db))).form).toBe('This trip is already cancelled');
  });
});

/* ---------- fix round 1: rulings ---------- */

describe('conductors, crew in two places, licences over the whole range', () => {
  it('a conductor added with no usual bus works a schedule, even when every bus has a usual conductor', async () => {
    await db.update(users).set({ busId: bus }).where(eq(users.id, suresh));
    const fresh = await createStaff({ role: 'conductor', name: 'New Conductor', phone: '9840077777', password: 'conductor pass 9' }, admin, db);
    expect((await createSchedule(daily({ conductorId: fresh }), admin, db)).created).toBe(7);
  });

  it('refuses a new time that would put a trip still to come in the past', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    // one of its trips leaves in five minutes
    await db.insert(trips).values({ scheduleId, busId: bus, routeId: chennaiMadurai, departAt: new Date(Date.now() + 5 * 60_000), status: 'scheduled', driverId: ravi, conductorId: suresh });
    const fields = await fieldsOf(updateSchedule(scheduleId, { departTime: '00:00', dateTo: WEEK.dateTo, driverId: ravi, conductorId: suresh, cleanerId: null }, admin, db));
    expect(fields.departTime).toMatch(/^That moves the trip of .+ to a time that has passed\. Pick a later time, or cancel that trip on the Trips page\.$/);
  });

  it('refuses a driver whose licence runs out before the last trip, on create, on extend and for one trip', async () => {
    await db.insert(crewDocuments).values({ crewId: selvam, type: 'licence', number: 'TN09 1', expiresOn: '2099-03-03' });
    expect((await fieldsOf(createSchedule(daily({ driverId: selvam }), admin, db))).driverId).toBe(
      'Driving licence runs out on 3 Mar 2099, before the last trip arrives on 8 Mar 2099',
    );

    await db.insert(crewDocuments).values({ crewId: ravi, type: 'licence', number: 'TN01 1', expiresOn: '2099-03-08' });
    const { scheduleId } = await createSchedule(daily(), admin, db);
    expect(
      (await fieldsOf(updateSchedule(scheduleId, { departTime: '21:30', dateTo: '2099-03-10', driverId: ravi, conductorId: suresh, cleanerId: null }, admin, db))).driverId,
    ).toBe('Driving licence runs out on 8 Mar 2099, before the last trip arrives on 11 Mar 2099');

    const late = (await tripsOf(scheduleId)).find((t) => t.departAt.toISOString().startsWith('2099-03-05'))!;
    expect((await fieldsOf(setTripCrew(late.id, { driverId: selvam, conductorId: suresh, cleanerId: null }, admin, db))).driverId).toBe(
      'Driving licence expired on 3 Mar 2099',
    );
  });

  it('refuses a driver, conductor or cleaner already on another bus at that time, naming the trip', async () => {
    const other = await addBus('bus_102');
    await createSchedule(daily({ busId: other, departTime: '22:15', driverId: selvam, conductorId: murugan, cleanerId: mani }), admin, db);

    expect((await fieldsOf(createSchedule(daily({ driverId: selvam }), admin, db))).driverId).toBe(
      'Selvam P is already driving bus_102 at 10:15 PM on Sun, 1 Mar',
    );
    expect((await fieldsOf(createSchedule(daily({ conductorId: murugan }), admin, db))).conductorId).toBe(
      'Murugan K is already the conductor of bus_102 at 10:15 PM on Sun, 1 Mar',
    );
    expect((await fieldsOf(createSchedule(daily({ cleanerId: mani }), admin, db))).cleanerId).toBe(
      'Mani S is already the cleaner of bus_102 at 10:15 PM on Sun, 1 Mar',
    );

    // a different crew is fine; then neither an edit nor one trip can borrow Selvam
    const { scheduleId } = await createSchedule(daily(), admin, db);
    expect(
      (await fieldsOf(updateSchedule(scheduleId, { departTime: '21:30', dateTo: WEEK.dateTo, driverId: selvam, conductorId: suresh, cleanerId: null }, admin, db))).driverId,
    ).toBe('Selvam P is already driving bus_102 at 10:15 PM on Sun, 1 Mar');
    const [first] = await tripsOf(scheduleId);
    expect((await fieldsOf(setTripCrew(first.id, { driverId: selvam, conductorId: suresh, cleanerId: null }, admin, db))).driverId).toBe(
      'Selvam P is already driving bus_102 at 10:15 PM on Sun, 1 Mar',
    );
    // a cancelled trip holds nobody
    const [theirs] = await db.select().from(trips).where(eq(trips.busId, other)).orderBy(asc(trips.departAt)).limit(1);
    await cancelTrip(theirs.id, admin, db);
    await setTripCrew(first.id, { driverId: selvam, conductorId: suresh, cleanerId: null }, admin, db);
  });

  it('refuses the very same schedule again with other crew', async () => {
    await createSchedule(daily(), admin, db);
    expect((await fieldsOf(createSchedule(daily({ driverId: selvam }), admin, db))).form).toBe('This schedule already exists with other crew. Edit it instead.');
  });
});

/* ---------- one trip at a time, and the bus's plan ---------- */

describe('createSingleTrip', () => {
  /** Chennai (0) to Vellore (180): three hours. */
  async function cityRoute(name: string, cities: string[], minutes: number[]) {
    const [res] = await db.insert(routes).values({ name, isActive: true });
    const routeId = Number(res.insertId);
    await db.insert(stops).values(cities.map((city, seq) => ({ routeId, seq, city, point: `${city} stand`, minutesFromStart: minutes[seq] })));
    return routeId;
  }
  const one = (over: Partial<SingleTripInput> = {}): SingleTripInput => ({
    busId: bus,
    routeId: chennaiMadurai,
    istDate: '2099-03-02',
    departTime: '07:00',
    driverId: ravi,
    conductorId: suresh,
    cleanerId: null,
    ...over,
  });

  it('adds one trip with no schedule, its crew on it, and logs create_trip', async () => {
    const { tripId } = await createSingleTrip(one({ cleanerId: mani }), admin, db);
    const [t] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(t).toMatchObject({ scheduleId: null, busId: bus, routeId: chennaiMadurai, status: 'scheduled', driverId: ravi, conductorId: suresh, cleanerId: mani });
    expect(t.departAt.toISOString()).toBe('2099-03-02T01:30:00.000Z');
    const [entry] = await recentActivity(1, db);
    expect(entry.text).toBe('added a trip of bus_101 on Chennai to Madurai at 7:00 AM on Mon, 2 Mar');
  });

  it('refuses a bus already on another trip at that time, naming it', async () => {
    await createSingleTrip(one(), admin, db);
    // 8 h 30 min later is the first free minute
    expect((await fieldsOf(createSingleTrip(one({ departTime: '15:00', driverId: selvam, conductorId: murugan }), admin, db))).form).toBe(
      'bus_101 is already on Chennai to Madurai at 7:00 AM on Mon, 2 Mar',
    );
    expect((await fieldsOf(createSingleTrip(one({ departTime: '07:00' }), admin, db))).departTime).toBe('bus_101 already has a trip leaving at 7:00 AM on Mon, 2 Mar. Pick another time.');
    await createSingleTrip(one({ departTime: '15:30' }), admin, db);
  });

  it('refuses crew already on another bus at that time, and a driver whose licence has run out', async () => {
    const other = await addBus('bus_102');
    await createSingleTrip(one({ busId: other, departTime: '06:00' }), admin, db);
    const f = await fieldsOf(createSingleTrip(one(), admin, db));
    expect(f.driverId).toBe('Ravi Kumar is already driving bus_102 at 6:00 AM on Mon, 2 Mar');
    expect(f.conductorId).toBe('Suresh is already the conductor of bus_102 at 6:00 AM on Mon, 2 Mar');

    await db.insert(crewDocuments).values({ crewId: selvam, type: 'licence', number: 'TN01 2000', expiresOn: '2099-03-01' });
    expect((await fieldsOf(createSingleTrip(one({ driverId: selvam, conductorId: murugan }), admin, db))).driverId).toBe('Driving licence expired on 1 Mar 2099');
  });

  it('wants the licence to last until the trip arrives, the next morning for a night trip', async () => {
    await db.insert(crewDocuments).values({ crewId: selvam, type: 'licence', number: 'TN01 2001', expiresOn: '2099-03-02' });
    // 9:30 PM on the 2nd, 8 h 30 min: in at 6:00 AM on the 3rd
    expect((await fieldsOf(createSingleTrip(one({ driverId: selvam, departTime: '21:30' }), admin, db))).driverId).toBe(
      'Driving licence runs out on 2 Mar 2099, before the trip arrives on 3 Mar 2099',
    );
    await createSingleTrip(one({ driverId: selvam, departTime: '07:00' }), admin, db);
  });

  it('warns when a schedule’s new time would not follow on, leaving its own trips out', async () => {
    const cv = await cityRoute('Chennai to Vellore', ['Chennai', 'Vellore'], [0, 180]);
    const vt = await cityRoute('Vellore to Trichy', ['Vellore', 'Trichy'], [0, 300]);
    const { scheduleId } = await createSchedule(daily({ routeId: cv, departTime: '07:00', dateFrom: '2099-03-02', dateTo: '2099-03-02' }), admin, db);
    await createSingleTrip(one({ routeId: vt, departTime: '11:00' }), admin, db);
    // as it is: in Vellore at 10:00 AM, the 11:00 AM trip follows on
    expect(await scheduleWarnings(scheduleId, { departTime: '07:00' }, db)).toMatchObject({ problems: [], total: 0 });
    // 7:50 AM: in at 10:50 AM, ten minutes before the next one leaves
    expect((await scheduleWarnings(scheduleId, { departTime: '07:50' }, db)).problems).toEqual([
      'Only 10 min in Vellore between arriving at 10:50 AM and leaving at 11:00 AM on Mon, 2 Mar',
    ]);
    // a later last day: the day added is checked too (the bus is in Trichy by then)
    expect((await scheduleWarnings(scheduleId, { departTime: '07:00', dateTo: '2099-03-03' }, db)).problems).toEqual([
      'Ends in Trichy at 4:00 PM on Mon, 2 Mar; next trip leaves Chennai at 7:00 AM on Tue, 3 Mar',
    ]);
  });

  it('refuses a time that has passed, a bad time or date, and a bus out of service', async () => {
    expect((await fieldsOf(createSingleTrip(one({ istDate: '2001-01-01' }), admin, db))).istDate).toBe('Pick today or a later day');
    const bad = await fieldsOf(createSingleTrip(one({ istDate: '2099-02-30', departTime: '7am' }), admin, db));
    expect(bad).toMatchObject({ istDate: 'Choose the day', departTime: 'Enter the time like 07:30' });
    const off = await addBus('bus_109', false);
    expect((await fieldsOf(createSingleTrip(one({ busId: off }), admin, db))).busId).toBe('bus_109 is not in service. Put it back in service on its page first.');
  });

  it('plans a bus: its trips in order with cities and crew, and the warnings of a trip from elsewhere', async () => {
    const cv = await cityRoute('Chennai to Vellore', ['Chennai', 'Vellore'], [0, 180]);
    const vt = await cityRoute('Vellore to Trichy', ['Vellore', 'Trichy'], [0, 300]);
    const ct = await cityRoute('Chennai to Trichy', ['Chennai', 'Trichy'], [0, 400]);
    await createSingleTrip(one({ routeId: cv, departTime: '07:00' }), admin, db);
    await createSingleTrip(one({ routeId: vt, departTime: '10:10' }), admin, db);

    const plan = await busPlan(bus, { fromDate: '2099-03-02', days: 1 }, db);
    expect(plan.trips.map((t) => [t.routeName, t.fromCity, t.toCity, t.arriveAt.toISOString(), t.driver?.name])).toEqual([
      ['Chennai to Vellore', 'Chennai', 'Vellore', '2099-03-02T04:30:00.000Z', 'Ravi Kumar'],
      ['Vellore to Trichy', 'Vellore', 'Trichy', '2099-03-02T09:40:00.000Z', 'Ravi Kumar'],
    ]);
    expect(plan.before).toBeNull();
    expect(continuityProblems(plan.trips).map((p) => p.kind)).toEqual(['turnaround']);

    // a trip from Chennai after it ended in Trichy: a warning, not a refusal
    const w = await planWarnings(bus, ct, [new Date('2099-03-02T12:30:00Z')], db);
    expect(w.problems).toEqual(['Ends in Trichy at 3:10 PM on Mon, 2 Mar; next trip leaves Chennai at 6:00 PM']);
    expect(w.before).toEqual({ city: 'Trichy', at: new Date('2099-03-02T09:40:00Z') });
    await createSingleTrip(one({ routeId: ct, departTime: '18:00' }), admin, db);
    expect((await busPlan(bus, { fromDate: '2099-03-03', days: 1 }, db)).before?.toCity).toBe('Trichy');
  });
});

/* ---------- step 3 final fixes ---------- */

describe('extending, licences to the arrival, and routes made longer', () => {
  it('refuses to extend a schedule of a bus out of service or a route not in use; the crew can still change', async () => {
    const { scheduleId } = await createSchedule(daily(), admin, db);
    await db.update(buses).set({ isActive: false }).where(eq(buses.id, bus));
    const longer = { departTime: '21:30', dateTo: '2099-03-10', driverId: ravi, conductorId: suresh, cleanerId: null };
    expect((await fieldsOf(updateSchedule(scheduleId, longer, admin, db))).dateTo).toBe('bus_101 is not in service. Put it back in service on its page first.');
    // no days added: the crew of the trips already made can still change
    await updateSchedule(scheduleId, { ...longer, dateTo: WEEK.dateTo, driverId: selvam }, admin, db);

    await db.update(buses).set({ isActive: true }).where(eq(buses.id, bus));
    await db.update(routes).set({ isActive: false }).where(eq(routes.id, chennaiMadurai));
    expect((await fieldsOf(updateSchedule(scheduleId, { ...longer, driverId: selvam }, admin, db))).dateTo).toBe(
      'Chennai to Madurai is not in use. Switch it on from its page first.',
    );
    expect(await tripsOf(scheduleId)).toHaveLength(7);
  });

  it('wants the licence to last until the last trip arrives, on create, on edit and for one trip', async () => {
    // Selvam's licence runs to 7 Mar; the 9:30 PM trip of the 7th arrives at 6:00 AM on the 8th
    await db.insert(crewDocuments).values({ crewId: selvam, type: 'licence', number: 'TN09 7', expiresOn: '2099-03-07' });
    expect((await fieldsOf(createSchedule(daily({ driverId: selvam }), admin, db))).driverId).toBe(
      'Driving licence runs out on 7 Mar 2099, before the last trip arrives on 8 Mar 2099',
    );
    const { scheduleId } = await createSchedule(daily(), admin, db);
    expect((await fieldsOf(updateSchedule(scheduleId, { departTime: '21:30', dateTo: WEEK.dateTo, driverId: selvam, conductorId: suresh, cleanerId: null }, admin, db))).driverId).toBe(
      'Driving licence runs out on 7 Mar 2099, before the last trip arrives on 8 Mar 2099',
    );
    const last = (await tripsOf(scheduleId)).at(-1)!;
    expect((await fieldsOf(setTripCrew(last.id, { driverId: selvam, conductorId: suresh, cleanerId: null }, admin, db))).driverId).toBe(
      'Driving licence runs out on 7 Mar 2099, before the trip arrives on 8 Mar 2099',
    );
    // a day trip on the 7th is in before the licence runs out
    const other = await addBus('bus_102');
    expect((await createSchedule(daily({ busId: other, departTime: '07:00', driverId: selvam, conductorId: murugan }), admin, db)).created).toBe(7);
  });

  describe('a route made longer', () => {
    async function stopsInput(routeId: number) {
      const rows = await db.select().from(stops).where(eq(stops.routeId, routeId)).orderBy(asc(stops.seq));
      return rows.map((s) => ({ id: s.id, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart }));
    }
    /** Chennai to Madurai with its last stop at `minutes`. */
    async function lastStopAt(minutes: number) {
      const list = await stopsInput(chennaiMadurai);
      list[list.length - 1] = { ...list[list.length - 1], minutesFromStart: minutes };
      return saveRoute(chennaiMadurai, { name: 'Chennai to Madurai', isActive: true, stops: list }, admin, db);
    }
    const routeError = async (p: Promise<unknown>) => {
      const e = await p.then(
        () => null,
        (error: unknown) => error,
      );
      expect(e).toBeInstanceOf(RouteError);
      return e as RouteError;
    };
    const lastMinutes = async () => (await stopsInput(chennaiMadurai)).at(-1)!.minutesFromStart;

    it('refuses a longer journey that runs a bus into its next trip, naming the first clash', async () => {
      // 9:30 PM, in at 6:00 AM; then a 7:00 AM trip of the same bus on the 2nd
      await createSchedule(daily({ dateTo: '2099-03-03' }), admin, db);
      const short = await addRoute('Madurai to Trichy', [0, 150]);
      await createSingleTrip({ busId: bus, routeId: short, istDate: '2099-03-02', departTime: '07:00', driverId: selvam, conductorId: murugan }, admin, db);

      const e = await routeError(lastStopAt(600));
      expect(e.message).toBe('bus_101’s 9:30 PM trip on Sun, 1 Mar would now arrive at 7:30 AM, after its 7:00 AM trip leaves.');
      expect(await lastMinutes()).toBe(510);
      // 9 h 30 min: in at 7:00 AM, just as the next one leaves
      await lastStopAt(570);
      expect(await lastMinutes()).toBe(570);
    });

    it('refuses a longer journey that puts the crew on two buses at once', async () => {
      await createSchedule(daily({ dateTo: '2099-03-03' }), admin, db);
      const other = await addBus('bus_102');
      // Ravi drives bus_102 at 6:30 AM on the 2nd, half an hour after bus_101 gets in
      await createSingleTrip({ busId: other, routeId: await addRoute('Madurai to Trichy', [0, 150]), istDate: '2099-03-02', departTime: '06:30', driverId: ravi, conductorId: murugan }, admin, db);

      const e = await routeError(lastStopAt(550));
      expect(e.message).toBe('bus_101’s 9:30 PM trip on Sun, 1 Mar would now arrive at 6:40 AM, while Ravi Kumar is driving bus_102 at 6:30 AM on Mon, 2 Mar.');
      expect(await lastMinutes()).toBe(510);
      await lastStopAt(540);
      expect(await lastMinutes()).toBe(540);
    });

    it('checks every bus on a route two buses share, and names the first clash by departure', async () => {
      // bus_101 runs it daily at 9:30 PM with nothing after; bus_102 runs it once at 8:00 PM (in at 4:30 AM)
      // and has a 5:00 AM trip after it, with other people on board
      await createSchedule(daily({ dateTo: '2099-03-03' }), admin, db);
      const other = await addBus('bus_102');
      const kannan = await addCrew('driver', 'Kannan R', '9840034564');
      const bala = await addStaff('conductor', 'Bala S', '9840023452');
      await createSingleTrip({ busId: other, routeId: chennaiMadurai, istDate: '2099-03-01', departTime: '20:00', driverId: selvam, conductorId: murugan }, admin, db);
      await createSingleTrip({ busId: other, routeId: await addRoute('Madurai to Trichy', [0, 150]), istDate: '2099-03-02', departTime: '05:00', driverId: kannan, conductorId: bala }, admin, db);

      const e = await routeError(lastStopAt(550));
      expect(e.message).toBe('bus_102’s 8:00 PM trip on Sun, 1 Mar would now arrive at 5:10 AM, after its 5:00 AM trip leaves.');
      expect(await lastMinutes()).toBe(510);
      // 9 h: bus_102 is in at 5:00 AM as its next trip leaves, and bus_101 has nothing after
      await lastStopAt(540);
      expect(await lastMinutes()).toBe(540);
    });

    it('catches a journey pushed past midnight into the bus’s next trip on the next day', async () => {
      // 3:00 PM, in at 11:30 PM the same day; the same bus leaves again at 12:15 AM
      const kannan = await addCrew('driver', 'Kannan R', '9840034564');
      await createSingleTrip({ busId: bus, routeId: chennaiMadurai, istDate: '2099-03-01', departTime: '15:00', driverId: ravi, conductorId: suresh }, admin, db);
      await createSingleTrip({ busId: bus, routeId: await addRoute('Madurai to Trichy', [0, 150]), istDate: '2099-03-02', departTime: '00:15', driverId: kannan, conductorId: murugan }, admin, db);

      const e = await routeError(lastStopAt(570));
      expect(e.message).toBe('bus_101’s 3:00 PM trip on Sun, 1 Mar would now arrive at 12:30 AM, after its 12:15 AM trip leaves.');
      expect(await lastMinutes()).toBe(510);
      // in at 12:15 AM exactly: fine
      await lastStopAt(555);
      expect(await lastMinutes()).toBe(555);
    });

    it('always saves a shorter journey, and a longer one with no trips to come', async () => {
      await createSchedule(daily({ dateTo: '2099-03-03' }), admin, db);
      const short = await addRoute('Madurai to Trichy', [0, 150]);
      await createSingleTrip({ busId: bus, routeId: short, istDate: '2099-03-02', departTime: '07:00', driverId: selvam, conductorId: murugan }, admin, db);
      await lastStopAt(400);
      expect(await lastMinutes()).toBe(400);
      // cancelled trips hold nothing
      await db.update(trips).set({ status: 'cancelled' }).where(eq(trips.routeId, chennaiMadurai));
      await lastStopAt(900);
      expect(await lastMinutes()).toBe(900);
    });
  });
});

describe('a bus or person switched off with trips still to come', () => {
  it('counts the trips still to come of a bus, a driver, a conductor and a cleaner', async () => {
    const { scheduleId } = await createSchedule(daily({ cleanerId: mani }), admin, db);
    const [first] = await tripsOf(scheduleId);
    await cancelTrip(first.id, admin, db);
    // one that has left does not count
    await db.insert(trips).values({ busId: bus, routeId: chennaiMadurai, departAt: new Date('2001-01-01T16:00:00Z'), status: 'departed', driverId: ravi, conductorId: suresh });
    expect(await tripsAhead({ busId: bus }, db)).toBe(6);
    expect(await tripsAhead({ driverId: ravi }, db)).toBe(6);
    expect(await tripsAhead({ conductorId: suresh }, db)).toBe(6);
    expect(await tripsAhead({ cleanerId: mani }, db)).toBe(6);
    expect(await tripsAhead({ driverId: selvam }, db)).toBe(0);
  });

  it('marks trips on the Trips page whose bus is out of service or whose crew is disabled', async () => {
    await createSchedule(daily({ cleanerId: mani }), admin, db);
    expect((await listTrips({ istDate: '2099-03-02' }, db))[0].problems).toEqual([]);
    await db.update(buses).set({ isActive: false }).where(eq(buses.id, bus));
    await db.update(crew).set({ status: 'disabled' }).where(eq(crew.id, ravi));
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, suresh));
    await db.update(crew).set({ status: 'disabled' }).where(eq(crew.id, mani));
    expect((await listTrips({ istDate: '2099-03-02' }, db))[0].problems).toEqual(['Bus out of service', 'Driver disabled', 'Conductor disabled', 'Cleaner disabled']);
  });
});
