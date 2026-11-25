import { and, asc, eq, gte, inArray, isNull, lte, or, sum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingPassengers, bookings, buses, crew, fares, routes, seatLegs, seatRequests, seats, stops, surcharges, trips, users } from '@/lib/db/schema';
import { sellWindow } from '@/lib/domain/booking';
import { seatClassOf, type FareRow, type SeatClass, type Surcharge } from '@/lib/domain/fares';
import { busTypeLine, deckSizes, type BusType, type DeckSizes, type SeatPattern } from '@/lib/domain/layout';
import { boardingDateKey, partFare } from '@/lib/domain/pricing';
import { seatState, type Leg } from '@/lib/domain/segments';
import type { SessionUser } from '@/lib/roles';
import type { TripSeat, TripStop } from '@/lib/server/seatmap';
import { getSettings } from '@/lib/server/settings';
import type { Person } from '@/lib/server/trips';

/* The trip desk: one trip's seats as staff see them, for the part of the route being sold. Unlike
   the public map it shows who is on each seat (booking code, passenger, until when a hold lasts),
   keeps quota seats apart, and works on a trip that has left (the conductor sells on board). It
   answers whether the person looking may sell this part now, and why not. Read only; holds run out
   by the clock here as everywhere (sweepExpired makes it permanent). */

export type DeskOccupant = {
  kind: 'booked' | 'hold' | 'request';
  fromSeq: number;
  toSeq: number;
  /** Null for legs made before bookings existed (sample data). */
  bookingId: number | null;
  code: string | null;
  passenger: string | null;
  /** When a hold or request runs out; null for a booked leg. */
  expiresAt: Date | null;
};

/**
 * A seat for the part asked: `state` is free, booked, held or partly for that part (quota seats get
 * a state too: the conductor sells them); `quota` marks seats kept for the conductor; `sellable`
 * says the viewer may pick it now; `occupants` are the live legs on it over the whole trip.
 */
export type DeskSeat = TripSeat & { quota: boolean; sellable: boolean; occupants: DeskOccupant[] };

export type TripDesk = {
  trip: {
    id: number;
    routeId: number;
    routeName: string;
    departAt: Date;
    status: 'scheduled' | 'cancelled' | 'departed';
    fromSeq: number;
    toSeq: number;
    boardAt: Date;
    dropAt: Date;
    surchargePercent: number;
    surchargeName: string | null;
    conductor: Person | null;
    driver: Person | null;
  };
  bus: { id: number; code: string; name: string; typeLine: string; isActive: boolean; decks: DeckSizes };
  stops: TripStop[];
  seats: DeskSeat[];
  /**
   * For the part: booked and held seats; free = seats still to sell (partly free ones included),
   * quota aside; quota = quota seats not yet taken; requests = seat requests waiting on the conductor.
   */
  counts: { booked: number; held: number; free: number; quota: number; requests: number };
  /** Confirmed bookings on the whole trip; null for the ticket team, who do not see takings. */
  takingsPaise: number | null;
  viewer: { canSellQuota: boolean; windowOpen: boolean; why: string | null };
  /** The most seats one staff booking may have (Settings: staffMaxSeats). */
  staffMaxSeats: number;
};

const MIN = 60_000;
const driverAlias = alias(crew, 'desk_driver');

const live = (l: { kind: string; expiresAt: Date | null }, now: Date) => l.kind === 'booked' || !l.expiresAt || l.expiresAt.getTime() > now.getTime();

/**
 * One trip's desk for the part fromSeq to toSeq (the whole route when that part is not on it), as
 * `viewer` sees it. Null when there is no such trip, or the viewer may not see it: a conductor who
 * does not work this trip, or anyone who is not staff.
 */
export async function getTripDesk(
  tripId: number,
  fromSeq: number,
  toSeq: number,
  viewer: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<TripDesk | null> {
  if (!Number.isSafeInteger(tripId) || tripId <= 0) return null;
  const role = viewer?.role;
  if (role !== 'admin' && role !== 'team' && role !== 'conductor') return null;

  const [t] = await database
    .select({
      id: trips.id,
      routeId: trips.routeId,
      departAt: trips.departAt,
      status: trips.status,
      busId: buses.id,
      code: buses.code,
      name: buses.name,
      isAc: buses.isAc,
      isActive: buses.isActive,
      busType: buses.busType,
      seatPattern: buses.seatPattern,
      routeName: routes.name,
      conductorId: trips.conductorId,
      conductorName: users.name,
      conductorPhone: users.phone,
      driverId: trips.driverId,
      driverName: driverAlias.name,
      driverPhone: driverAlias.phone,
    })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(users, eq(users.id, trips.conductorId))
    .leftJoin(driverAlias, eq(driverAlias.id, trips.driverId))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!t) return null;
  const ownConductor = role === 'conductor' && t.conductorId === viewer.id;
  if (role === 'conductor' && !ownConductor) return null;

  const stopRows = await database
    .select({ seq: stops.seq, city: stops.city, point: stops.point, minutesFromStart: stops.minutesFromStart })
    .from(stops)
    .where(eq(stops.routeId, t.routeId))
    .orderBy(asc(stops.seq));
  if (stopRows.length < 2) return null;
  // a part that is not on the route becomes the whole route
  let from = stopRows.find((s) => s.seq === fromSeq);
  let to = stopRows.find((s) => s.seq === toSeq);
  if (!from || !to || from.seq >= to.seq) {
    from = stopRows[0];
    to = stopRows[stopRows.length - 1];
  }
  const boardAt = new Date(t.departAt.getTime() + from.minutesFromStart * MIN);
  const dropAt = new Date(t.departAt.getTime() + to.minutesFromStart * MIN);
  const boardDate = boardingDateKey(t.departAt, from.minutesFromStart);

  const [seatRows, legRows, fareRows, ruleRows, waiting, takings, settingsNow] = await Promise.all([
    database
      .select({ id: seats.id, label: seats.label, kind: seats.kind, deck: seats.deck, row: seats.row, col: seats.col, isQuota: seats.isQuota, isDouble: seats.isDouble })
      .from(seats)
      .where(eq(seats.busId, t.busId))
      .orderBy(asc(seats.deck), asc(seats.row), asc(seats.col)),
    database
      .select({
        seatId: seatLegs.seatId,
        fromSeq: seatLegs.fromSeq,
        toSeq: seatLegs.toSeq,
        kind: seatLegs.kind,
        expiresAt: seatLegs.expiresAt,
        bookingId: seatLegs.bookingId,
        code: bookings.code,
        passenger: bookingPassengers.name,
      })
      .from(seatLegs)
      .leftJoin(bookings, eq(bookings.id, seatLegs.bookingId))
      .leftJoin(bookingPassengers, eq(bookingPassengers.id, seatLegs.passengerId))
      .where(eq(seatLegs.tripId, t.id))
      .orderBy(asc(seatLegs.fromSeq), asc(seatLegs.id)),
    database.select({ fromSeq: fares.fromSeq, toSeq: fares.toSeq, seatClass: fares.seatClass, amountPaise: fares.amountPaise }).from(fares).where(eq(fares.routeId, t.routeId)),
    database
      .select({
        id: surcharges.id,
        name: surcharges.name,
        percent: surcharges.percent,
        dateFrom: surcharges.dateFrom,
        dateTo: surcharges.dateTo,
        weekdays: surcharges.weekdays,
        routeId: surcharges.routeId,
        busId: surcharges.busId,
        isActive: surcharges.isActive,
      })
      .from(surcharges)
      .where(and(eq(surcharges.isActive, true), or(isNull(surcharges.dateTo), gte(surcharges.dateTo, boardDate)), or(isNull(surcharges.dateFrom), lte(surcharges.dateFrom, boardDate)))),
    // a request waits while its booking's hold lasts
    database
      .select({ id: seatRequests.id, expiresAt: bookings.holdExpiresAt })
      .from(seatRequests)
      .innerJoin(bookings, eq(bookings.id, seatRequests.bookingId))
      .where(and(eq(seatRequests.tripId, t.id), eq(seatRequests.status, 'pending'), eq(bookings.status, 'held'))),
    database
      .select({ total: sum(bookings.totalPaise) })
      .from(bookings)
      .where(and(eq(bookings.tripId, t.id), eq(bookings.status, 'confirmed'))),
    getSettings(database),
  ]);

  // may this viewer sell this part now, and if not, why
  let why: string | null = null;
  if (t.status === 'cancelled') why = 'This trip has been cancelled';
  else if (!t.isActive) why = `${t.code} is not in service`;
  else if (!sellWindow(ownConductor ? 'conductor' : role, boardAt, dropAt, now, settingsNow.saleCutoffMinutes) || (t.status === 'departed' && !ownConductor)) {
    const cut = settingsNow.saleCutoffMinutes;
    why = ownConductor
      ? `The bus has reached ${to.city}`
      : boardAt.getTime() > now.getTime() && t.status !== 'departed'
        ? `Sales close ${cut} ${cut === 1 ? 'minute' : 'minutes'} before boarding`
        : `The bus has left ${from.city}`;
  }
  const windowOpen = why === null;

  const rules: Surcharge[] = ruleRows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
  const ruleName = new Map(ruleRows.map((r) => [r.id, r.name]));
  const priceOf = new Map<SeatClass, ReturnType<typeof partFare>>();
  const price = (cls: SeatClass) => {
    if (!priceOf.has(cls)) {
      priceOf.set(cls, partFare({ rows: fareRows as FareRow[], stops: stopRows, from: from.seq, to: to.seq, cls, rules, departAt: t.departAt, routeId: t.routeId, busId: t.busId }));
    }
    return priceOf.get(cls)!;
  };
  const cityAt = new Map(stopRows.map((s) => [s.seq, s.city]));

  const legsOf = new Map<number, typeof legRows>();
  for (const l of legRows) {
    if (!live(l, now)) continue;
    legsOf.set(l.seatId, [...(legsOf.get(l.seatId) ?? []), l]);
  }

  const ask = { from: from.seq, to: to.seq };
  const counts = { booked: 0, held: 0, free: 0, quota: 0, requests: waiting.filter((r) => !r.expiresAt || r.expiresAt.getTime() > now.getTime()).length };
  const seatList: DeskSeat[] = seatRows.map((s) => {
    const seatClass = seatClassOf(s);
    const quota = Boolean(s.isQuota);
    const legs = legsOf.get(s.id) ?? [];
    const st = seatState(legs as Leg[], ask, now);
    const open = st.state === 'free' || st.state === 'partly';
    if (st.state === 'booked') counts.booked++;
    else if (st.state === 'held') counts.held++;
    else if (quota) counts.quota++;
    else counts.free++;
    const base = {
      id: s.id,
      label: s.label,
      kind: s.kind,
      deck: s.deck,
      row: s.row,
      col: s.col,
      isDouble: Boolean(s.isDouble),
      seatClass,
      state: st.state,
      farePaise: open ? (price(seatClass)?.amountPaise ?? null) : null,
      quota,
      sellable: windowOpen && open && (!quota || ownConductor),
      occupants: legs.map((l) => ({
        kind: l.kind,
        fromSeq: l.fromSeq,
        toSeq: l.toSeq,
        bookingId: l.bookingId,
        code: l.code,
        passenger: l.passenger,
        expiresAt: l.kind === 'booked' ? null : l.expiresAt,
      })),
    };
    if (st.state === 'partly') {
      return { ...base, freeFromCity: cityAt.get(st.freeFrom!), freeToCity: cityAt.get(st.freeTo!), freeFromSeq: st.freeFrom, freeToSeq: st.freeTo };
    }
    return base;
  });

  const applied = seatList.map((s) => price(s.seatClass)).find((p) => p !== null) ?? null;

  return {
    trip: {
      id: t.id,
      routeId: t.routeId,
      routeName: t.routeName,
      departAt: t.departAt,
      status: t.status,
      fromSeq: from.seq,
      toSeq: to.seq,
      boardAt,
      dropAt,
      surchargePercent: applied?.percent ?? 0,
      surchargeName: applied?.ruleId != null ? (ruleName.get(applied.ruleId) ?? null) : null,
      conductor: t.conductorId !== null && t.conductorName !== null ? { id: t.conductorId, name: t.conductorName, phone: t.conductorPhone } : null,
      driver: t.driverId !== null && t.driverName !== null ? { id: t.driverId, name: t.driverName, phone: t.driverPhone } : null,
    },
    bus: {
      id: t.busId,
      code: t.code,
      name: t.name,
      typeLine: busTypeLine({ isAc: Boolean(t.isAc), busType: t.busType as BusType, pattern: t.seatPattern as SeatPattern }),
      isActive: Boolean(t.isActive),
      decks: deckSizes(seatRows),
    },
    stops: stopRows.map((s) => ({ ...s, at: new Date(t.departAt.getTime() + s.minutesFromStart * MIN) })),
    seats: seatList,
    counts,
    // the ticket team does not see takings: the figure never leaves the server for them
    takingsPaise: role === 'team' ? null : Number(takings[0]?.total ?? 0),
    viewer: { canSellQuota: ownConductor, windowOpen, why },
    staffMaxSeats: settingsNow.staffMaxSeats,
  };
}

export type TripCount = { total: number; booked: number; held: number; quota: number };

/**
 * How full each trip is on any part of it: seats on the bus, seats with a sale, seats only on hold
 * (a live hold or request, no sale), and quota seats. For the team's and the conductor's trip lists.
 */
export async function tripCounts(tripIds: number[], now: Date = new Date(), database: DbOrTx = appDb): Promise<Map<number, TripCount>> {
  const out = new Map<number, TripCount>();
  const ids = [...new Set(tripIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (ids.length === 0) return out;
  const tripRows = await database.select({ id: trips.id, busId: trips.busId }).from(trips).where(inArray(trips.id, ids));
  const busIds = [...new Set(tripRows.map((t) => t.busId))];
  const [seatRows, legRows] = await Promise.all([
    busIds.length ? database.select({ busId: seats.busId, isQuota: seats.isQuota }).from(seats).where(inArray(seats.busId, busIds)) : [],
    database.select({ tripId: seatLegs.tripId, seatId: seatLegs.seatId, kind: seatLegs.kind, expiresAt: seatLegs.expiresAt }).from(seatLegs).where(inArray(seatLegs.tripId, ids)),
  ]);
  for (const t of tripRows) {
    const mine = seatRows.filter((s) => s.busId === t.busId);
    const booked = new Set<number>();
    const held = new Set<number>();
    for (const l of legRows) {
      if (l.tripId !== t.id || !live(l, now)) continue;
      (l.kind === 'booked' ? booked : held).add(l.seatId);
    }
    for (const id of booked) held.delete(id);
    out.set(t.id, { total: mine.length, booked: booked.size, held: held.size, quota: mine.filter((s) => s.isQuota).length });
  }
  return out;
}

/** Active agents by name, for "Referred by" on the desk. */
export async function activeAgents(database: DbOrTx = appDb): Promise<{ id: number; name: string; phone: string | null }[]> {
  return database
    .select({ id: users.id, name: users.name, phone: users.phone })
    .from(users)
    .where(and(eq(users.role, 'agent'), eq(users.status, 'active')))
    .orderBy(asc(users.name), asc(users.id));
}
