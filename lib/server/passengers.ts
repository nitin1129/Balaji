import { and, asc, eq, inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingItems, bookingPassengers, bookings, buses, routes, stops, trips } from '@/lib/db/schema';
import type { Gender } from '@/lib/domain/enquiry';
import type { SessionUser } from '@/lib/roles';

/* A trip's passenger list, for the conductor on the bus: every passenger with a ticket, in the order
   they board (stop, then seat), with their seats (a second seat for the rest of their way listed with
   them), where they get off, and the contact phone to call. Holds are not on it: only paid bookings.
   The trip's own conductor (trips.conductor_id) sees it, and admin and the ticket team read it too;
   anyone else gets null, never a hint that the trip exists. */

const MIN = 60_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

export type PassengerLine = {
  boardSeq: number;
  city: string;
  point: string;
  /** When the bus is at the boarding stop (UTC instant). */
  at: Date;
  seatLabels: string[];
  name: string;
  age: number;
  gender: Gender;
  /** The booking's contact phone, as stored (normalizePhone). */
  phone: string;
  code: string;
  paid: boolean;
  dropCity: string;
};

export type PassengerList = {
  trip: { id: number; routeName: string; busCode: string; departAt: Date };
  lines: PassengerLine[];
  /** When this list was read: what the offline copy says it is from. */
  savedAt: Date;
};

/** "S2" < "S10" < "U1": seat labels in the order people read them. */
const bySeat = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;

export async function passengerList(tripId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<PassengerList | null> {
  if (!isId(tripId) || !viewer) return null;
  const staff = viewer.role === 'admin' || viewer.role === 'team';
  if (!staff && !(viewer.role === 'conductor' && isId(viewer.id))) return null;
  const [t] = await database
    .select({ id: trips.id, routeId: trips.routeId, departAt: trips.departAt, conductorId: trips.conductorId, routeName: routes.name, busCode: buses.code })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!t || (!staff && t.conductorId !== viewer.id)) return null;
  const savedAt = new Date();

  const [stopRows, booked] = await Promise.all([
    database
      .select({ seq: stops.seq, city: stops.city, point: stops.point, minutes: stops.minutesFromStart })
      .from(stops)
      .where(eq(stops.routeId, t.routeId))
      .orderBy(asc(stops.seq)),
    database
      .select({ id: bookings.id, code: bookings.code, fromSeq: bookings.fromSeq, toSeq: bookings.toSeq, phone: bookings.contactPhone, confirmedAt: bookings.confirmedAt })
      .from(bookings)
      .where(and(eq(bookings.tripId, t.id), eq(bookings.status, 'confirmed'))),
  ]);
  const trip = { id: t.id, routeName: t.routeName, busCode: t.busCode, departAt: t.departAt };
  if (booked.length === 0) return { trip, lines: [], savedAt };

  const ids = booked.map((b) => b.id);
  const [people, items] = await Promise.all([
    database
      .select({ id: bookingPassengers.id, bookingId: bookingPassengers.bookingId, name: bookingPassengers.name, age: bookingPassengers.age, gender: bookingPassengers.gender })
      .from(bookingPassengers)
      .where(inArray(bookingPassengers.bookingId, ids))
      .orderBy(asc(bookingPassengers.sort), asc(bookingPassengers.id)),
    database
      .select({ passengerId: bookingItems.passengerId, seatLabel: bookingItems.seatLabel })
      .from(bookingItems)
      .where(inArray(bookingItems.bookingId, ids))
      .orderBy(asc(bookingItems.fromSeq), asc(bookingItems.id)),
  ]);
  const stop = (seq: number) => stopRows.find((s) => s.seq === seq);
  const bookingOf = new Map(booked.map((b) => [b.id, b]));

  const lines: PassengerLine[] = [];
  for (const p of people) {
    const b = bookingOf.get(p.bookingId);
    if (!b) continue;
    const board = stop(b.fromSeq);
    const seatLabels = [...new Set(items.filter((i) => i.passengerId === p.id).map((i) => i.seatLabel))];
    lines.push({
      boardSeq: b.fromSeq,
      city: board?.city ?? `Stop ${b.fromSeq + 1}`,
      point: board?.point ?? '',
      at: new Date(t.departAt.getTime() + (board?.minutes ?? 0) * MIN),
      seatLabels,
      name: p.name,
      age: p.age,
      gender: p.gender,
      phone: b.phone,
      code: b.code,
      paid: b.confirmedAt !== null,
      dropCity: stop(b.toSeq)?.city ?? `Stop ${b.toSeq + 1}`,
    });
  }
  lines.sort((a, z) => a.boardSeq - z.boardSeq || bySeat(a.seatLabels[0] ?? '', z.seatLabels[0] ?? '') || a.code.localeCompare(z.code));
  return { trip, lines, savedAt };
}
