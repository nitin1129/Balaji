import { and, asc, count, desc, eq, exists, gte, inArray, like, lt, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingEvents, bookingItems, bookingPassengers, bookings, buses, routes, seatRequests, seats, stops, trips, users } from '@/lib/db/schema';
import { BOOKING_STATUSES, type BookingChannel, type BookingStatus } from '@/lib/domain/booking';
import { isDateKey } from '@/lib/domain/documents';
import type { Gender } from '@/lib/domain/enquiry';
import type { SeatClass } from '@/lib/domain/fares';
import { istMidnight } from '@/lib/domain/schedule';
import type { SessionUser } from '@/lib/roles';

/* The Bookings list and one booking's page, for staff. Admin and the ticket team see every booking;
   a conductor sees only bookings on trips he works (trips.conductor_id); nobody else sees any.
   Read only. Dates are the India date the passenger boards. */

export const BOOKINGS_PAGE = 50;
export const BOOKING_CHANNELS: BookingChannel[] = ['admin', 'team', 'conductor'];

export type BookingFilter = {
  /** Code ("BR-7K4"), phone digits ("98400") or a passenger's name ("priya"). */
  q?: string;
  /** The India date the passenger boards, YYYY-MM-DD. */
  istDate?: string;
  routeId?: number;
  busId?: number;
  status?: BookingStatus;
  channel?: BookingChannel;
  /** From 1. */
  page?: number;
};

export type BookingRow = {
  id: number;
  code: string;
  status: BookingStatus;
  channel: BookingChannel;
  tripId: number;
  routeName: string;
  busCode: string;
  boardCity: string;
  dropCity: string;
  /** When the bus is at the boarding stop (UTC instant). */
  boardAt: Date;
  seats: string[];
  /** The first passenger's name. */
  lead: string | null;
  passengers: number;
  totalPaise: number;
  phone: string;
  holdExpiresAt: Date | null;
  createdAt: Date;
};

const MIN = 60_000;
const DAY_MS = 86_400_000;
const boardStop = alias(stops, 'board_stop');
const dropStop = alias(stops, 'drop_stop');

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
/** A LIKE pattern that matches the text anywhere, its own % and _ taken literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Which bookings this person may see at all, or null for none. */
function scopeOf(viewer: SessionUser): SQL | undefined | null {
  if (viewer?.role === 'admin' || viewer?.role === 'team') return undefined;
  if (viewer?.role === 'conductor' && isId(viewer.id)) return eq(trips.conductorId, viewer.id);
  return null;
}

/** The search box: the code, the phone's digits, or any passenger's name. */
function searchOf(raw: string): SQL | null {
  const q = raw.trim().slice(0, 60);
  if (!q) return null;
  const parts: SQL[] = [like(bookings.code, containing(q.toUpperCase()))];
  let digits = q.replace(/\D/g, '');
  // "+91 98400 12", "919840012345", "09840012345": the country code and trunk 0 are not part of the stored number
  if (q.startsWith('+91')) digits = digits.slice(2);
  else if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length > 10 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length >= 3) parts.push(like(bookings.contactPhone, containing(digits)));
  if (/\p{L}/u.test(q)) {
    parts.push(
      exists(
        appDb
          .select({ one: sql`1` })
          .from(bookingPassengers)
          .where(and(eq(bookingPassengers.bookingId, bookings.id), like(bookingPassengers.name, containing(q.replace(/\s+/g, ' '))))),
      ),
    );
  }
  return or(...parts)!;
}

/**
 * Bookings matching the filter, newest first, 50 a page, with the total that match. Read only:
 * a hold past its time shows as `held` until sweepExpired runs (the pages run it first).
 */
export async function listBookings(
  filter: BookingFilter,
  viewer: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ rows: BookingRow[]; total: number }> {
  void now;
  const scope = scopeOf(viewer);
  if (scope === null) return { rows: [], total: 0 };
  const f = filter ?? {};
  const where: (SQL | undefined)[] = [scope];
  if (f.istDate && isDateKey(f.istDate)) {
    const start = istMidnight(f.istDate);
    // the trip left at most two days before (a long route boards later), and before the day is out
    where.push(gte(trips.departAt, new Date(start.getTime() - 2 * DAY_MS)), lt(trips.departAt, new Date(start.getTime() + DAY_MS)));
    // the India date of the boarding stop (UTC + 5:30)
    where.push(sql`DATE(DATE_ADD(${trips.departAt}, INTERVAL (${boardStop.minutesFromStart} + 330) MINUTE)) = ${f.istDate}`);
  }
  if (isId(f.routeId)) where.push(eq(trips.routeId, f.routeId));
  if (isId(f.busId)) where.push(eq(trips.busId, f.busId));
  if (f.status && (BOOKING_STATUSES as readonly string[]).includes(f.status)) where.push(eq(bookings.status, f.status));
  if (f.channel && BOOKING_CHANNELS.includes(f.channel)) where.push(eq(bookings.channel, f.channel));
  if (typeof f.q === 'string') {
    const s = searchOf(f.q);
    if (s) where.push(s);
  }
  const cond = and(...where);
  const page = Math.max(1, Math.min(Number.isSafeInteger(f.page) ? f.page! : 1, 10_000));

  const base = () =>
    database
      .select({
        id: bookings.id,
        code: bookings.code,
        status: bookings.status,
        channel: bookings.channel,
        tripId: bookings.tripId,
        routeName: routes.name,
        busCode: buses.code,
        departAt: trips.departAt,
        boardCity: boardStop.city,
        boardMinutes: boardStop.minutesFromStart,
        dropCity: dropStop.city,
        totalPaise: bookings.totalPaise,
        phone: bookings.contactPhone,
        holdExpiresAt: bookings.holdExpiresAt,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .innerJoin(buses, eq(buses.id, trips.busId))
      .leftJoin(boardStop, and(eq(boardStop.routeId, trips.routeId), eq(boardStop.seq, bookings.fromSeq)))
      .leftJoin(dropStop, and(eq(dropStop.routeId, trips.routeId), eq(dropStop.seq, bookings.toSeq)));

  const [rows, [{ n }]] = await Promise.all([
    base()
      .where(cond)
      .orderBy(desc(bookings.createdAt), desc(bookings.id))
      .limit(BOOKINGS_PAGE)
      .offset((page - 1) * BOOKINGS_PAGE),
    database
      .select({ n: count() })
      .from(bookings)
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .leftJoin(boardStop, and(eq(boardStop.routeId, trips.routeId), eq(boardStop.seq, bookings.fromSeq)))
      .where(cond),
  ]);
  if (rows.length === 0) return { rows: [], total: Number(n) };

  const ids = rows.map((r) => r.id);
  const [items, people] = await Promise.all([
    database
      .select({ bookingId: bookingItems.bookingId, label: bookingItems.seatLabel })
      .from(bookingItems)
      .where(inArray(bookingItems.bookingId, ids))
      .orderBy(asc(bookingItems.id)),
    database
      .select({ bookingId: bookingPassengers.bookingId, name: bookingPassengers.name })
      .from(bookingPassengers)
      .where(inArray(bookingPassengers.bookingId, ids))
      .orderBy(asc(bookingPassengers.sort), asc(bookingPassengers.id)),
  ]);

  return {
    total: Number(n),
    rows: rows.map((r) => {
      const theirs = people.filter((p) => p.bookingId === r.id);
      return {
        id: r.id,
        code: r.code,
        status: r.status,
        channel: r.channel,
        tripId: r.tripId,
        routeName: r.routeName,
        busCode: r.busCode,
        boardCity: r.boardCity ?? '',
        dropCity: r.dropCity ?? '',
        boardAt: new Date(r.departAt.getTime() + (r.boardMinutes ?? 0) * MIN),
        seats: [...new Set(items.filter((i) => i.bookingId === r.id).map((i) => i.label))],
        lead: theirs[0]?.name ?? null,
        passengers: theirs.length,
        totalPaise: r.totalPaise,
        phone: r.phone,
        holdExpiresAt: r.holdExpiresAt,
        createdAt: r.createdAt,
      };
    }),
  };
}

export type BookingStop = { seq: number; city: string; point: string; at: Date };

export type BookingDetail = {
  id: number;
  code: string;
  ticketToken: string;
  status: BookingStatus;
  channel: BookingChannel;
  trip: { id: number; routeName: string; busCode: string; busName: string; departAt: Date; status: 'scheduled' | 'cancelled' | 'departed'; conductorId: number | null };
  board: BookingStop;
  drop: BookingStop;
  /** The trip's stops, for picking where an added seat starts and ends. */
  stops: BookingStop[];
  phone: string;
  email: string | null;
  totalPaise: number;
  surchargePercent: number;
  surchargeName: string | null;
  holdExpiresAt: Date | null;
  confirmedAt: Date | null;
  confirmedBy: string | null;
  utr: string | null;
  bookedBy: string;
  agent: { id: number; name: string } | null;
  createdAt: Date;
  passengers: {
    id: number;
    name: string;
    age: number;
    gender: Gender;
    items: { seatLabel: string; seatClass: SeatClass; fromSeq: number; toSeq: number; fromCity: string; toCity: string; farePaise: number; isExtra: boolean; isQuota: boolean }[];
  }[];
  requests: { seatLabel: string; status: 'pending' | 'approved' | 'declined' | 'lapsed'; freeFromCity: string; freeToCity: string }[];
  events: { kind: string; text: string | null; at: Date; by: string | null }[];
};

const bookedByUser = alias(users, 'booked_by_user');
const confirmedByUser = alias(users, 'confirmed_by_user');
const agentUser = alias(users, 'agent_user');

/** One booking as staff see it, or null when there is none or the viewer may not see it. */
export async function getBooking(id: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<BookingDetail | null> {
  if (!isId(id)) return null;
  const scope = scopeOf(viewer);
  if (scope === null) return null;
  const [b] = await database
    .select({
      id: bookings.id,
      code: bookings.code,
      ticketToken: bookings.ticketToken,
      status: bookings.status,
      channel: bookings.channel,
      fromSeq: bookings.fromSeq,
      toSeq: bookings.toSeq,
      phone: bookings.contactPhone,
      email: bookings.email,
      totalPaise: bookings.totalPaise,
      surchargePercent: bookings.surchargePercent,
      surchargeName: bookings.surchargeName,
      holdExpiresAt: bookings.holdExpiresAt,
      confirmedAt: bookings.confirmedAt,
      utr: bookings.utr,
      createdAt: bookings.createdAt,
      tripId: trips.id,
      routeId: trips.routeId,
      departAt: trips.departAt,
      tripStatus: trips.status,
      conductorId: trips.conductorId,
      routeName: routes.name,
      busCode: buses.code,
      busName: buses.name,
      bookedBy: bookedByUser.name,
      confirmedBy: confirmedByUser.name,
      agentId: agentUser.id,
      agentName: agentUser.name,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(bookedByUser, eq(bookedByUser.id, bookings.bookedBy))
    .leftJoin(confirmedByUser, eq(confirmedByUser.id, bookings.confirmedBy))
    .leftJoin(agentUser, eq(agentUser.id, bookings.agentId))
    .where(and(eq(bookings.id, id), scope))
    .limit(1);
  if (!b) return null;

  const eventBy = alias(users, 'event_by');
  const [stopRows, people, items, reqs, events] = await Promise.all([
    database
      .select({ seq: stops.seq, city: stops.city, point: stops.point, minutes: stops.minutesFromStart })
      .from(stops)
      .where(eq(stops.routeId, b.routeId))
      .orderBy(asc(stops.seq)),
    database.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, b.id)).orderBy(asc(bookingPassengers.sort), asc(bookingPassengers.id)),
    database.select().from(bookingItems).where(eq(bookingItems.bookingId, b.id)).orderBy(asc(bookingItems.id)),
    database
      .select({ seatLabel: seats.label, status: seatRequests.status, freeFrom: seatRequests.freeFrom, freeTo: seatRequests.freeTo })
      .from(seatRequests)
      .innerJoin(seats, eq(seats.id, seatRequests.seatId))
      .where(eq(seatRequests.bookingId, b.id))
      .orderBy(asc(seatRequests.id)),
    database
      .select({ kind: bookingEvents.kind, text: bookingEvents.text, at: bookingEvents.createdAt, by: eventBy.name })
      .from(bookingEvents)
      .leftJoin(eventBy, eq(eventBy.id, bookingEvents.byUser))
      .where(eq(bookingEvents.bookingId, b.id))
      .orderBy(asc(bookingEvents.createdAt), asc(bookingEvents.id)),
  ]);
  const stopList: BookingStop[] = stopRows.map((s) => ({ seq: s.seq, city: s.city, point: s.point, at: new Date(b.departAt.getTime() + s.minutes * MIN) }));
  const stopAt = (seq: number): BookingStop => stopList.find((s) => s.seq === seq) ?? { seq, city: `Stop ${seq + 1}`, point: '', at: b.departAt };
  const city = (seq: number) => stopAt(seq).city;

  return {
    id: b.id,
    code: b.code,
    ticketToken: b.ticketToken,
    status: b.status,
    channel: b.channel,
    trip: { id: b.tripId, routeName: b.routeName, busCode: b.busCode, busName: b.busName, departAt: b.departAt, status: b.tripStatus, conductorId: b.conductorId },
    board: stopAt(b.fromSeq),
    drop: stopAt(b.toSeq),
    stops: stopList,
    phone: b.phone,
    email: b.email,
    totalPaise: b.totalPaise,
    surchargePercent: b.surchargePercent,
    surchargeName: b.surchargeName,
    holdExpiresAt: b.holdExpiresAt,
    confirmedAt: b.confirmedAt,
    confirmedBy: b.confirmedBy,
    utr: b.utr,
    bookedBy: b.bookedBy,
    agent: b.agentId !== null && b.agentName !== null ? { id: b.agentId, name: b.agentName } : null,
    createdAt: b.createdAt,
    passengers: people.map((p) => ({
      id: p.id,
      name: p.name,
      age: p.age,
      gender: p.gender,
      items: items
        .filter((i) => i.passengerId === p.id)
        .map((i) => ({
          seatLabel: i.seatLabel,
          seatClass: i.seatClass,
          fromSeq: i.fromSeq,
          toSeq: i.toSeq,
          fromCity: city(i.fromSeq),
          toCity: city(i.toSeq),
          farePaise: i.farePaise,
          isExtra: Boolean(i.isExtra),
          isQuota: Boolean(i.isQuota),
        })),
    })),
    requests: reqs.map((r) => ({ seatLabel: r.seatLabel, status: r.status, freeFromCity: city(r.freeFrom), freeToCity: city(r.freeTo) })),
    events: events.map((e) => ({ kind: e.kind, text: e.text, at: e.at, by: e.by })),
  };
}
