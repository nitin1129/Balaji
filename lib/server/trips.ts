import { and, asc, count, countDistinct, eq, gt, gte, inArray, isNull, lt, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, crew, routes, seatLegs, seats, stops, trips, users } from '@/lib/db/schema';
import { expandSchedule } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { ScheduleError, checkCrew, checkCrewFree, failSchedule, routeDurations, type CrewInput } from '@/lib/server/schedules';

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
};

const DAY_MS = 86_400_000;
const driver = alias(crew, 'driver');
const cleaner = alias(crew, 'cleaner');

const person = (id: number | null, name: string | null, phone: string | null): Person | null =>
  id !== null && name !== null ? { id, name, phone } : null;

/** The trips leaving on one India day (from midnight to midnight), soonest first, optionally of one route or bus. */
export async function listTrips(filter: { istDate: string; routeId?: number; busId?: number }, database: DbOrTx = appDb): Promise<TripRow[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(filter.istDate)) return [];
  const [start] = expandSchedule({ departTime: '00:00', weekdays: 127, dateFrom: filter.istDate, dateTo: filter.istDate });
  if (!start) return [];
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
          or(eq(seatLegs.kind, 'booked'), and(eq(seatLegs.kind, 'hold'), or(isNull(seatLegs.expiresAt), gt(seatLegs.expiresAt, now)))),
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
    };
  });
}

/** The trip, locked for a change, with what the log says about it. */
async function lockTrip(tripId: number, database: DbOrTx) {
  if (!Number.isSafeInteger(tripId) || tripId <= 0) failSchedule('form', 'No trip with that id');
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
      busCode: buses.code,
      routeName: routes.name,
    })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .where(eq(trips.id, tripId))
    .for('update');
  if (!t) failSchedule('form', 'No trip with that id');
  return t!;
}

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
  await database.transaction(async (tx) => {
    // the same lock order as the schedules: the bus, then the people, then trips
    const [peek] = Number.isSafeInteger(tripId) && tripId > 0 ? await tx.select({ busId: trips.busId }).from(trips).where(eq(trips.id, tripId)).limit(1) : [];
    if (peek) await tx.select({ id: buses.id }).from(buses).where(eq(buses.id, peek.busId)).for('update');
    const t = await lockTrip(tripId, tx);
    if (t.status === 'cancelled') failSchedule('form', 'This trip is cancelled, so its crew can’t change');
    if (t.status === 'departed' || t.departAt <= new Date()) failSchedule('form', 'This trip has already left, so its crew can’t change');
    const team = await checkCrew(input ?? ({} as CrewInput), istDateKey(t.departAt), tx);
    const duration = (await routeDurations([t.routeId], tx)).get(t.routeId) ?? 0;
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
 * Cancel one trip that has not left. Refused while it has booked seats: refunds and moving people
 * come with bookings, in a later step. Logs `cancel_trip`.
 */
export async function cancelTrip(tripId: number, actorId: number, database: DbOrTx = appDb): Promise<void> {
  await database.transaction(async (tx) => {
    const t = await lockTrip(tripId, tx);
    if (t.status === 'cancelled') failSchedule('form', 'This trip is already cancelled');
    if (t.status === 'departed' || t.departAt <= new Date()) failSchedule('form', 'This trip has already left');
    const [{ n }] = await tx
      .select({ n: countDistinct(seatLegs.seatId) })
      .from(seatLegs)
      .where(and(eq(seatLegs.tripId, t.id), eq(seatLegs.kind, 'booked')))
      .for('update');
    const sold = Number(n ?? 0);
    if (sold > 0) failSchedule('form', `This trip has ${sold} booked ${sold === 1 ? 'seat' : 'seats'}, so it can’t be cancelled here`);
    await tx.update(trips).set({ status: 'cancelled' }).where(eq(trips.id, t.id));
    await logActivity(actorId, 'cancel_trip', 'trip', t.id, about(t), tx);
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
