import { and, asc, count, countDistinct, desc, eq, gt, gte, inArray, isNull, lt, ne, notInArray, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, crew, routes, schedules, seatLegs, seats, stops, trips, users } from '@/lib/db/schema';
import { addDays } from '@/lib/domain/documents';
import { continuityProblems, type PlanLeg } from '@/lib/domain/plan';
import { expandSchedule, istMidnight } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { closeOpenEnquiries } from '@/lib/server/enquiry-close';
import {
  LONGEST_MS,
  NOT_IN_SERVICE,
  ScheduleError,
  checkCrew,
  checkCrewFree,
  failSchedule,
  isDateKey,
  isId,
  isTime,
  lockBus,
  lockRoute,
  planTrips,
  routeDurations,
  usableRoute,
  type CrewInput,
  type ScheduleErrors,
} from '@/lib/server/schedules';
import { duplicateKey } from '@/lib/server/users';

/* Trips: one bus leaving on one route at one time, made by a schedule. The Trips page lists one
   India day at a time with who is working each trip and how full it is. One trip's crew can change
   (a sick driver) and a trip with no bookings can be cancelled; a trip that has left, or is
   cancelled, stays as it is. Errors are ScheduleErrors, so the forms read them the same way. */

export { ScheduleError };

export type Person = { id: number; name: string; phone: string | null };

export type TripRow = {
  id: number;
  scheduleId: number | null;
  departAt: Date;
  /** When it reaches its last stop. */
  arriveAt: Date;
  status: 'scheduled' | 'cancelled' | 'departed';
  /** It has left (by status or by the clock). */
  isPast: boolean;
  busId: number;
  busCode: string;
  busName: string;
  routeId: number;
  routeName: string;
  driver: Person | null;
  conductor: Person | null;
  cleaner: Person | null;
  seatsTotal: number;
  /** Seats sold on any part of the trip. */
  seatsBooked: number;
  /** Seats with no booking and no live hold on any part of the trip. */
  seatsFree: number;
  /** What stands in its way: "Bus out of service", "Driver disabled", "Conductor disabled", "Cleaner disabled". */
  problems: string[];
};

const DAY_MS = 86_400_000;
const driver = alias(crew, 'driver');
const cleaner = alias(crew, 'cleaner');

const person = (id: number | null, name: string | null, phone: string | null): Person | null =>
  id !== null && name !== null ? { id, name, phone } : null;

/** The trips leaving on one India day (from midnight to midnight), soonest first, optionally of one route or bus. */
export async function listTrips(filter: { istDate: string; routeId?: number; busId?: number }, database: DbOrTx = appDb): Promise<TripRow[]> {
  if (!isDateKey(filter.istDate)) return [];
  const start = istMidnight(filter.istDate);
  const where: SQL[] = [gte(trips.departAt, start), lt(trips.departAt, new Date(start.getTime() + DAY_MS))];
  if (filter.routeId) where.push(eq(trips.routeId, filter.routeId));
  if (filter.busId) where.push(eq(trips.busId, filter.busId));

  const rows = await database
    .select({
      id: trips.id,
      scheduleId: trips.scheduleId,
      departAt: trips.departAt,
      status: trips.status,
      busId: trips.busId,
      busCode: buses.code,
      busName: buses.name,
      busActive: buses.isActive,
      routeId: trips.routeId,
      routeName: routes.name,
      driverId: trips.driverId,
      driverName: driver.name,
      driverPhone: driver.phone,
      driverStatus: driver.status,
      conductorId: trips.conductorId,
      conductorName: users.name,
      conductorPhone: users.phone,
      conductorStatus: users.status,
      cleanerId: trips.cleanerId,
      cleanerName: cleaner.name,
      cleanerPhone: cleaner.phone,
      cleanerStatus: cleaner.status,
    })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(driver, eq(driver.id, trips.driverId))
    .leftJoin(users, eq(users.id, trips.conductorId))
    .leftJoin(cleaner, eq(cleaner.id, trips.cleanerId))
    .where(and(...where))
    .orderBy(asc(trips.departAt), asc(buses.code), asc(trips.id));
  if (rows.length === 0) return [];

  const now = new Date();
  const tripIds = rows.map((r) => r.id);
  const busIds = [...new Set(rows.map((r) => r.busId))];
  const [totals, booked, taken, durations] = await Promise.all([
    database.select({ busId: seats.busId, n: count() }).from(seats).where(inArray(seats.busId, busIds)).groupBy(seats.busId),
    database
      .select({ tripId: seatLegs.tripId, n: countDistinct(seatLegs.seatId) })
      .from(seatLegs)
      .where(and(inArray(seatLegs.tripId, tripIds), eq(seatLegs.kind, 'booked')))
      .groupBy(seatLegs.tripId),
    database
      .select({ tripId: seatLegs.tripId, n: countDistinct(seatLegs.seatId) })
      .from(seatLegs)
      .where(
        and(
          inArray(seatLegs.tripId, tripIds),
          // a live hold, or a request waiting for the conductor, keeps its seat too
          or(eq(seatLegs.kind, 'booked'), and(inArray(seatLegs.kind, ['hold', 'request']), or(isNull(seatLegs.expiresAt), gt(seatLegs.expiresAt, now)))),
        ),
      )
      .groupBy(seatLegs.tripId),
    routeDurations(rows.map((r) => r.routeId), database),
  ]);

  return rows.map((r) => {
    const seatsTotal = Number(totals.find((t) => t.busId === r.busId)?.n ?? 0);
    const used = Number(taken.find((t) => t.tripId === r.id)?.n ?? 0);
    return {
      id: r.id,
      scheduleId: r.scheduleId,
      departAt: r.departAt,
      arriveAt: new Date(r.departAt.getTime() + (durations.get(r.routeId) ?? 0) * 60_000),
      status: r.status,
      isPast: r.status === 'departed' || r.departAt <= now,
      busId: r.busId,
      busCode: r.busCode,
      busName: r.busName,
      routeId: r.routeId,
      routeName: r.routeName,
      driver: person(r.driverId, r.driverName, r.driverPhone),
      conductor: person(r.conductorId, r.conductorName, r.conductorPhone),
      cleaner: person(r.cleanerId, r.cleanerName, r.cleanerPhone),
      seatsTotal,
      seatsBooked: Number(booked.find((b) => b.tripId === r.id)?.n ?? 0),
      seatsFree: Math.max(0, seatsTotal - used),
      problems: [
        ...(r.busActive ? [] : ['Bus out of service']),
        ...(r.driverId !== null && r.driverStatus !== 'active' ? ['Driver disabled'] : []),
        ...(r.conductorId !== null && r.conductorStatus !== 'active' ? ['Conductor disabled'] : []),
        ...(r.cleanerId !== null && r.cleanerStatus !== 'active' ? ['Cleaner disabled'] : []),
      ],
    };
  });
}

/**
 * How many trips still to come (scheduled, not yet left) use a bus, or have this driver, conductor
 * or cleaner on them: what switching it or them off leaves behind. Read only.
 */
export async function tripsAhead(who: TripsOf, database: DbOrTx = appDb): Promise<number> {
  const [column, id] =
    'busId' in who ? [trips.busId, who.busId] : 'driverId' in who ? [trips.driverId, who.driverId] : 'conductorId' in who ? [trips.conductorId, who.conductorId] : [trips.cleanerId, who.cleanerId];
  if (!isId(id)) return 0;
  const [row] = await database
    .select({ n: count() })
    .from(trips)
    .where(and(eq(column, id), eq(trips.status, 'scheduled'), gt(trips.departAt, new Date())));
  return Number(row?.n ?? 0);
}

const NO_TRIP = 'No trip with that id';

/** Its bus, read without a lock: which bus row to lock first. */
async function peekTrip(tripId: number, database: DbOrTx) {
  if (!Number.isSafeInteger(tripId) || tripId <= 0) failSchedule('form', NO_TRIP);
  const [t] = await database
    .select({ busId: trips.busId, routeId: trips.routeId, departAt: trips.departAt, status: trips.status })
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!t) failSchedule('form', NO_TRIP);
  return t!;
}

/**
 * The trip, locked for a change (the trips row alone, last in the lock order), with what the log
 * says about it: its bus number and route name, read plainly.
 */
async function lockTrip(tripId: number, database: DbOrTx) {
  const [t] = await database
    .select({
      id: trips.id,
      departAt: trips.departAt,
      status: trips.status,
      driverId: trips.driverId,
      conductorId: trips.conductorId,
      cleanerId: trips.cleanerId,
      busId: trips.busId,
      routeId: trips.routeId,
    })
    .from(trips)
    .where(eq(trips.id, tripId))
    .for('update');
  if (!t) failSchedule('form', NO_TRIP);
  const [[b], [r]] = await Promise.all([
    database.select({ code: buses.code }).from(buses).where(eq(buses.id, t!.busId)).limit(1),
    database.select({ name: routes.name }).from(routes).where(eq(routes.id, t!.routeId)).limit(1),
  ]);
  return { ...t!, busCode: b?.code ?? '', routeName: r?.name ?? '' };
}

const refuseLeftOrCancelled = (t: { status: string; departAt: Date }, cancelled: string, left: string) => {
  if (t.status === 'cancelled') failSchedule('form', cancelled);
  if (t.status === 'departed' || t.departAt <= new Date()) failSchedule('form', left);
};

const about = (t: { busCode: string; routeName: string; departAt: Date }) => ({
  busCode: t.busCode,
  routeName: t.routeName,
  departAt: t.departAt.toISOString(),
  when: `${formatIstTime(t.departAt)} on ${formatIstDate(t.departAt)}`,
});

/**
 * Change who works one trip: an active driver (not with a licence run out by that day), an active
 * conductor and, optionally, a cleaner. Not for a trip that has left or is cancelled. Logs
 * `set_trip_crew` with what changed; no change, no entry.
 */
export async function setTripCrew(tripId: number, input: CrewInput, actorId: number, database: DbOrTx = appDb): Promise<void> {
  const CANCELLED = 'This trip is cancelled, so its crew can’t change';
  const LEFT = 'This trip has already left, so its crew can’t change';
  await database.transaction(async (tx) => {
    // the same lock order as the schedules: the bus, then (the route and) the people, then the trip
    const peek = await peekTrip(tripId, tx);
    refuseLeftOrCancelled(peek, CANCELLED, LEFT);
    await lockBus(peek.busId, tx);
    const duration = (await lockRoute(peek.routeId, tx))?.duration ?? 0;
    // the licence has to last until the trip arrives, which may be the next day
    const team = await checkCrew(input ?? ({} as CrewInput), istDateKey(peek.departAt), tx, istDateKey(new Date(peek.departAt.getTime() + duration * 60_000)), 'the trip arrives on');
    const t = await lockTrip(tripId, tx);
    refuseLeftOrCancelled(t, CANCELLED, LEFT);
    // its time moved (a schedule edit) between the first look and the lock: check again from the start
    if (t.departAt.getTime() !== peek.departAt.getTime()) failSchedule('form', 'This trip just changed. Reload the page and try again.');
    await checkCrewFree(team, t.busId, [{ at: t.departAt, duration }], [t.id], tx);

    const changed = [
      ...(team.driverId !== t.driverId ? ['driver'] : []),
      ...(team.conductorId !== t.conductorId ? ['conductor'] : []),
      ...(team.cleanerId !== (t.cleanerId ?? null) ? ['cleaner'] : []),
    ];
    if (changed.length === 0) return;
    await tx.update(trips).set(team).where(eq(trips.id, t.id));
    await logActivity(actorId, 'set_trip_crew', 'trip', t.id, { ...about(t), changed }, tx);
  });
}

/**
 * Cancel one trip that has not left. Refused while it has booked seats (refunds and moving people
 * come in a later step), and while seats are on hold or a seat request waits for the conductor. Its open enquiries are cancelled with it ("Trip cancelled by
 * Bus Radio"). Logs `cancel_trip` with how many enquiries closed.
 */
export async function cancelTrip(tripId: number, actorId: number, database: DbOrTx = appDb): Promise<void> {
  await database.transaction(async (tx) => {
    // the bus first, then the trip: the same order as every other change
    await lockBus((await peekTrip(tripId, tx)).busId, tx);
    const t = await lockTrip(tripId, tx);
    refuseLeftOrCancelled(t, 'This trip is already cancelled', 'This trip has already left');
    const [{ n }] = await tx
      .select({ n: countDistinct(seatLegs.seatId) })
      .from(seatLegs)
      .where(and(eq(seatLegs.tripId, t.id), eq(seatLegs.kind, 'booked')))
      .for('update');
    const sold = Number(n ?? 0);
    if (sold > 0) failSchedule('form', `This trip has ${sold} booked ${sold === 1 ? 'seat' : 'seats'}, so it can’t be cancelled here`);
    // a live hold, or a seat request waiting for the conductor (its request leg), is someone mid-sale
    const [{ h }] = await tx
      .select({ h: countDistinct(seatLegs.seatId) })
      .from(seatLegs)
      .where(and(eq(seatLegs.tripId, t.id), inArray(seatLegs.kind, ['hold', 'request']), or(isNull(seatLegs.expiresAt), gt(seatLegs.expiresAt, new Date()))))
      .for('update');
    const held = Number(h ?? 0);
    if (held > 0) {
      failSchedule('form', `This trip has ${held} ${held === 1 ? 'seat' : 'seats'} on hold or waiting for the conductor, so it can’t be cancelled yet. Let the holds go, or wait for them to run out`);
    }
    await tx.update(trips).set({ status: 'cancelled' }).where(eq(trips.id, t.id));
    // the enquiries last, after the bus and the trip
    const closedEnquiries = await closeOpenEnquiries([t.id], 'Trip cancelled by Bus Radio', actorId, tx);
    await logActivity(actorId, 'cancel_trip', 'trip', t.id, { ...about(t), closedEnquiries }, tx);
  });
}

/** Every stop of a route in order: for the trip line on the Trips page. */
export async function stopCities(routeIds: number[], database: DbOrTx = appDb): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (routeIds.length === 0) return out;
  const rows = await database
    .select({ routeId: stops.routeId, city: stops.city })
    .from(stops)
    .where(inArray(stops.routeId, [...new Set(routeIds)]))
    .orderBy(asc(stops.routeId), asc(stops.seq));
  for (const r of rows) out.set(r.routeId, [...(out.get(r.routeId) ?? []), r.city]);
  return out;
}

/* ---------- one trip on its own ---------- */

export type SingleTripInput = {
  busId: number;
  routeId: number;
  /** YYYY-MM-DD, the India day it leaves. */
  istDate: string;
  /** HH:MM, India time. */
  departTime: string;
  driverId: number;
  conductorId: number;
  cleanerId?: number | null;
};

/**
 * One trip with no schedule: a bus that goes Chennai to Vellore today and Vellore to Trichy next.
 * The same rules as a schedule's trips: a bus in service, a route in use, an active driver whose
 * licence covers the day, an active conductor (and cleaner if any), the bus on no other trip at the
 * time (the routes' journeys counted) and nobody on it working another bus then. A trip from another
 * city than where the bus will be is allowed: the forms warn about that. Logs `create_trip`.
 */
export async function createSingleTrip(input: SingleTripInput, actorId: number, database: DbOrTx = appDb): Promise<{ tripId: number; departAt: Date }> {
  const now = new Date();
  const today = istDateKey(now);
  const errors: ScheduleErrors = {};
  if (!isId(input?.busId)) errors.busId = 'Choose the bus';
  if (!isId(input?.routeId)) errors.routeId = 'Choose the route';
  if (!isDateKey(input?.istDate)) errors.istDate = 'Choose the day';
  else if (input.istDate < today) errors.istDate = 'Pick today or a later day';
  if (!isTime(input?.departTime)) errors.departTime = 'Enter the time like 07:30';
  if (Object.keys(errors).length > 0) throw new ScheduleError(errors);

  const [at] = expandSchedule({ departTime: input.departTime, weekdays: 127, dateFrom: input.istDate, dateTo: input.istDate });
  if (at <= now) failSchedule('departTime', 'That time has already passed. Pick a later time.');

  try {
    return await database.transaction(async (tx) => {
      // the same order as the schedules: the bus, then the people, then trips
      const bus = await lockBus(input.busId, tx);
      if (!bus) failSchedule('busId', 'That bus is no longer there. Choose another.');
      if (!bus!.isActive) failSchedule('busId', NOT_IN_SERVICE(bus!.code));
      const route = await usableRoute(input.routeId, tx);
      // the licence has to last until the trip arrives, which may be the next day
      const team = await checkCrew(input, input.istDate, tx, istDateKey(new Date(at.getTime() + route.duration * 60_000)), 'the trip arrives on');
      const { fresh } = await planTrips(bus!.id, bus!.code, [{ at, routeId: route.id, duration: route.duration }], [], tx);
      if (fresh.length === 0) failSchedule('departTime', `${bus!.code} already has a trip leaving at ${formatIstTime(at)} on ${formatIstDate(at)}. Pick another time.`);
      await checkCrewFree(team, bus!.id, [{ at, duration: route.duration }], [], tx);

      const [res] = await tx.insert(trips).values({ scheduleId: null, busId: bus!.id, routeId: route.id, departAt: at, status: 'scheduled', ...team });
      const tripId = Number(res.insertId);
      await logActivity(actorId, 'create_trip', 'trip', tripId, about({ busCode: bus!.code, routeName: route.name, departAt: at }), tx);
      return { tripId, departAt: at };
    });
  } catch (error) {
    if (duplicateKey(error) !== null) throw new ScheduleError({ departTime: 'Another trip of this bus was just saved at that time. Reload and try again.' });
    throw error;
  }
}

/* ---------- a bus's plan ---------- */

export type PlanTrip = PlanLeg & {
  scheduleId: number | null;
  busId: number;
  busCode: string;
  routeId: number;
  routeName: string;
  fromPoint: string;
  toPoint: string;
  /** It has left (by status or by the clock). */
  isPast: boolean;
  driver: Person | null;
  conductor: Person | null;
  cleaner: Person | null;
};

export type BusPlan = {
  /** The trips leaving in the days asked for, in time order. */
  trips: PlanTrip[];
  /** The last trip (not cancelled) leaving before those days: where the bus starts from. */
  before: PlanTrip | null;
  /** The first trip (not cancelled) leaving after them. */
  after: PlanTrip | null;
};

type Ends = { from: { city: string; point: string }; to: { city: string; point: string }; minutes: number };

/** The first and last stop of each route, and its journey in minutes. */
async function routeEnds(routeIds: number[], database: DbOrTx): Promise<Map<number, Ends>> {
  const out = new Map<number, Ends>();
  if (routeIds.length === 0) return out;
  const rows = await database
    .select({ routeId: stops.routeId, city: stops.city, point: stops.point, minutes: stops.minutesFromStart })
    .from(stops)
    .where(inArray(stops.routeId, [...new Set(routeIds)]))
    .orderBy(asc(stops.routeId), asc(stops.seq));
  for (const r of rows) {
    const had = out.get(r.routeId);
    const here = { city: r.city, point: r.point };
    out.set(r.routeId, had ? { ...had, to: here, minutes: r.minutes } : { from: here, to: here, minutes: 0 });
  }
  return out;
}

/** The trips matching `where`, in time order; `isPast` is judged at `now` (the clock unless given). */
async function readPlan(where: SQL | undefined, order: 'asc' | 'desc', limit: number | null, database: DbOrTx, now: Date = new Date()): Promise<PlanTrip[]> {
  const q = database
    .select({
      id: trips.id,
      scheduleId: trips.scheduleId,
      departAt: trips.departAt,
      status: trips.status,
      busId: trips.busId,
      busCode: buses.code,
      routeId: trips.routeId,
      routeName: routes.name,
      driverId: trips.driverId,
      driverName: driver.name,
      driverPhone: driver.phone,
      conductorId: trips.conductorId,
      conductorName: users.name,
      conductorPhone: users.phone,
      cleanerId: trips.cleanerId,
      cleanerName: cleaner.name,
      cleanerPhone: cleaner.phone,
    })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(driver, eq(driver.id, trips.driverId))
    .leftJoin(users, eq(users.id, trips.conductorId))
    .leftJoin(cleaner, eq(cleaner.id, trips.cleanerId))
    .where(where)
    .orderBy(order === 'asc' ? asc(trips.departAt) : desc(trips.departAt), asc(trips.id));
  const rows = limit === null ? await q : await q.limit(limit);
  const ends = await routeEnds(rows.map((r) => r.routeId), database);
  return rows
    .map((r) => {
      const e = ends.get(r.routeId);
      return {
        id: r.id,
        scheduleId: r.scheduleId,
        departAt: r.departAt,
        arriveAt: new Date(r.departAt.getTime() + (e?.minutes ?? 0) * 60_000),
        status: r.status,
        isPast: r.status === 'departed' || r.departAt <= now,
        busId: r.busId,
        busCode: r.busCode,
        routeId: r.routeId,
        routeName: r.routeName,
        fromCity: e?.from.city ?? '',
        toCity: e?.to.city ?? '',
        fromPoint: e?.from.point ?? '',
        toPoint: e?.to.point ?? '',
        driver: person(r.driverId, r.driverName, r.driverPhone),
        conductor: person(r.conductorId, r.conductorName, r.conductorPhone),
        cleaner: person(r.cleanerId, r.cleanerName, r.cleanerPhone),
      };
    })
    .sort((a, b) => a.departAt.getTime() - b.departAt.getTime() || a.id - b.id);
}

/** Whose trips: one bus's, or one driver's, conductor's or cleaner's on any bus. */
export type TripsOf = { busId: number } | { driverId: number } | { conductorId: number } | { cleanerId: number };

export type UpcomingTrip = PlanTrip & {
  /** It has left and not yet arrived. */
  onTheWay: boolean;
};

/**
 * The trips still to come for a bus or one of the crew, soonest first: not cancelled, and not yet
 * arrived (a trip on the road counts, marked `onTheWay`). A profile's "upcoming trips". Read only.
 */
export async function upcomingTrips(who: TripsOf, opts: { now?: Date; limit: number }, database: DbOrTx = appDb): Promise<UpcomingTrip[]> {
  const now = opts.now ?? new Date();
  const limit = Math.min(Math.max(1, Math.floor(opts.limit) || 1), 50);
  const [column, id] =
    'busId' in who
      ? [trips.busId, who.busId]
      : 'driverId' in who
        ? [trips.driverId, who.driverId]
        : 'conductorId' in who
          ? [trips.conductorId, who.conductorId]
          : [trips.cleanerId, who.cleanerId];
  if (!isId(id)) return [];
  // a trip that left within the longest journey may still be on the road
  const where = and(eq(column, id), ne(trips.status, 'cancelled'), gte(trips.departAt, new Date(now.getTime() - LONGEST_MS)));
  const out: UpcomingTrip[] = [];
  for (const t of await readPlan(where, 'asc', limit + 20, database, now)) {
    if (t.arriveAt <= now) continue;
    out.push({ ...t, onTheWay: t.departAt <= now });
    if (out.length === limit) break;
  }
  return out;
}

/**
 * A bus's trips leaving on `days` India days from `fromDate`, in time order with each route's first
 * and last city, the arrival and the crew, plus the trip just before (where the bus starts from)
 * and the one just after. Read only.
 */
export async function busPlan(busId: number, range: { fromDate: string; days: number }, database: DbOrTx = appDb): Promise<BusPlan> {
  if (!isId(busId) || !isDateKey(range?.fromDate)) return { trips: [], before: null, after: null };
  const days = Math.min(Math.max(1, Math.floor(range.days) || 1), 62);
  const start = istMidnight(range.fromDate);
  const end = new Date(start.getTime() + days * DAY_MS);
  const mine = eq(trips.busId, busId);
  const live = ne(trips.status, 'cancelled');
  const [inRange, before, after] = await Promise.all([
    readPlan(and(mine, gte(trips.departAt, start), lt(trips.departAt, end)), 'asc', null, database),
    readPlan(and(mine, live, lt(trips.departAt, start)), 'desc', 1, database),
    readPlan(and(mine, live, gte(trips.departAt, end)), 'asc', 1, database),
  ]);
  return { trips: inRange, before: before[0] ?? null, after: after[0] ?? null };
}

/**
 * What a planner should know before adding trips for a bus on a route at these times: each new
 * trip against the bus's trips around it, either side (one leaving from another city than where the
 * bus will be, or too short a turnaround). Warnings only, never a refusal. `before` is where the bus
 * is just before the first new trip: its last arrival. Read only.
 */
export async function planWarnings(
  busId: number,
  routeId: number,
  planned: Date[],
  database: DbOrTx = appDb,
  /** Trips left out, as if they were not there: a schedule's own trips still to come when its time is being changed. */
  ignore: number[] = [],
): Promise<{ problems: string[]; total: number; before: { city: string; at: Date } | null }> {
  const at = planned.filter((d) => d instanceof Date && !Number.isNaN(d.getTime())).sort((a, b) => a.getTime() - b.getTime());
  if (!isId(busId) || !isId(routeId) || at.length === 0) return { problems: [], total: 0, before: null };
  const from = new Date(at[0].getTime() - LONGEST_MS);
  const to = new Date(at[at.length - 1].getTime() + LONGEST_MS);
  const skip = ignore.filter(isId);
  const live = and(eq(trips.busId, busId), ne(trips.status, 'cancelled'), skip.length ? notInArray(trips.id, skip) : undefined);
  const [around, earlier, later, ends] = await Promise.all([
    readPlan(and(live, gte(trips.departAt, from), lt(trips.departAt, to)), 'asc', null, database),
    readPlan(and(live, lt(trips.departAt, from)), 'desc', 1, database),
    readPlan(and(live, gte(trips.departAt, to)), 'asc', 1, database),
    routeEnds([routeId], database),
  ]);
  const r = ends.get(routeId);
  if (!r) return { problems: [], total: 0, before: null };
  // the new trips get ids below zero; one already there at that very time is not new
  const fresh: PlanLeg[] = at
    .filter((d) => !around.some((t) => t.departAt.getTime() === d.getTime()))
    .map((d, i) => ({ id: -1 - i, fromCity: r.from.city, toCity: r.to.city, departAt: d, arriveAt: new Date(d.getTime() + r.minutes * 60_000), status: 'scheduled' }));
  const legs = [...earlier, ...around, ...fresh, ...later];
  // each message carries its own day, so a schedule's warnings day after day stay apart
  const problems = continuityProblems(legs).filter((p) => p.tripId < 0 || p.afterTripId < 0);
  const prev = [...earlier, ...around].filter((t) => t.departAt < at[0]).sort((a, b) => b.departAt.getTime() - a.departAt.getTime())[0];
  return {
    problems: problems.slice(0, 5).map((p) => p.message),
    total: problems.length,
    before: prev ? { city: prev.toCity, at: prev.arriveAt } : null,
  };
}

/** Where a bus is at an instant: the city its last trip (not cancelled) leaving before then ends in, and when it gets there. */
export async function whereabouts(busId: number, at: Date, database: DbOrTx = appDb): Promise<{ city: string; at: Date } | null> {
  if (!isId(busId) || !(at instanceof Date) || Number.isNaN(at.getTime())) return null;
  const [prev] = await readPlan(and(eq(trips.busId, busId), ne(trips.status, 'cancelled'), lt(trips.departAt, at)), 'desc', 1, database);
  return prev ? { city: prev.toCity, at: prev.arriveAt } : null;
}

/**
 * What doesn't follow on if a schedule's trips still to come move to `departTime` (and, with a
 * later `dateTo`, the days added): those trips at their new times against the bus's other trips,
 * the schedule's own trips still to come left out. Read only.
 */
export async function scheduleWarnings(
  scheduleId: number,
  change: { departTime: string; dateTo?: string },
  database: DbOrTx = appDb,
): Promise<{ problems: string[]; total: number; before: { city: string; at: Date } | null }> {
  const none = { problems: [], total: 0, before: null };
  if (!isId(scheduleId) || !isTime(change?.departTime)) return none;
  const [s] = await database.select().from(schedules).where(eq(schedules.id, scheduleId)).limit(1);
  if (!s) return none;
  const now = new Date();
  const ahead = await database
    .select({ id: trips.id, at: trips.departAt })
    .from(trips)
    .where(and(eq(trips.scheduleId, scheduleId), eq(trips.status, 'scheduled'), gt(trips.departAt, now)));
  const at = (day: string) => expandSchedule({ departTime: change.departTime, weekdays: 127, dateFrom: day, dateTo: day })[0];
  const moved = ahead.map((t) => at(istDateKey(t.at)));
  const added =
    isDateKey(change.dateTo) && change.dateTo > s.dateTo
      ? expandSchedule({ departTime: change.departTime, weekdays: s.weekdays, dateFrom: addDays(s.dateTo, 1), dateTo: change.dateTo })
      : [];
  const planned = [...moved, ...added].filter((d) => d > now);
  return planWarnings(s.busId, s.routeId, planned, database, ahead.map((t) => t.id));
}
