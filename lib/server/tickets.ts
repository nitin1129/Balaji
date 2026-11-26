import { and, asc, eq, inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingItems, bookingPassengers, bookings, buses, routes, stops, trips } from '@/lib/db/schema';
import type { BookingStatus } from '@/lib/domain/booking';
import type { Gender } from '@/lib/domain/enquiry';
import { env } from '@/lib/env';

/* The ticket: a public page at /t/<token>, opened by the booking's ticket token alone (128 random
   bits). The booking code is printed in UPI notes and read out on the phone, so it never opens a
   ticket. Only a confirmed booking is a ticket; a cancelled one still opens, marked cancelled. What it
   shows is what the passenger and the conductor need, and nothing more: no ids, the phone masked. */

const MIN = 60_000;
/** The shape insertBooking makes: 16 random bytes, base64url, no padding. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

/** "/t/<token>": the ticket's address on this site. */
export function ticketPath(token: string): string {
  return `/t/${token}`;
}

/** The ticket's full link, on APP_URL (the real domain once the owner sets it), for messages and the QR code. */
export function ticketUrl(token: string): string {
  return `${env.APP_URL.replace(/\/+$/, '')}${ticketPath(token)}`;
}

/** "9840012345" -> "98••• ••345"; any other number keeps its first two (three with a +) and last three characters. */
export function maskPhone(phone: string): string {
  if (/^\d{10}$/.test(phone)) return `${phone.slice(0, 2)}••• ••${phone.slice(7)}`;
  const head = phone.startsWith('+') ? 3 : 2;
  if (phone.length <= head + 3) return '•'.repeat(phone.length);
  return `${phone.slice(0, head)}${'•'.repeat(phone.length - head - 3)}${phone.slice(-3)}`;
}

export type TicketStop = { city: string; point: string; at: Date };

export type TicketView = {
  code: string;
  status: BookingStatus;
  trip: { routeName: string; busCode: string; busName: string; departAt: Date };
  board: TicketStop;
  drop: TicketStop;
  /** In the order they were typed, each with every seat they sit on (a second seat for the rest of their way too). */
  passengers: { name: string; age: number; gender: Gender; seats: string[] }[];
  totalPaise: number;
  phoneMasked: string;
  /** When "Payment received" was pressed. */
  issuedAt: Date | null;
};

/** The ticket for this token, or null: no such token, not a token at all, or not (yet) a ticket. */
export async function getTicket(token: string, database: DbOrTx = appDb): Promise<TicketView | null> {
  if (typeof token !== 'string' || !TOKEN.test(token)) return null;
  const [b] = await database
    .select({
      id: bookings.id,
      token: bookings.ticketToken,
      code: bookings.code,
      status: bookings.status,
      fromSeq: bookings.fromSeq,
      toSeq: bookings.toSeq,
      phone: bookings.contactPhone,
      totalPaise: bookings.totalPaise,
      confirmedAt: bookings.confirmedAt,
      routeId: trips.routeId,
      departAt: trips.departAt,
      routeName: routes.name,
      busCode: buses.code,
      busName: buses.name,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(eq(bookings.ticketToken, token), inArray(bookings.status, ['confirmed', 'cancelled'])))
    .limit(1);
  // the column's collation ignores case: the token's letters must match exactly
  if (!b || b.token !== token) return null;
  const [stopRows, people, items] = await Promise.all([
    database
      .select({ seq: stops.seq, city: stops.city, point: stops.point, minutes: stops.minutesFromStart })
      .from(stops)
      .where(and(eq(stops.routeId, b.routeId), inArray(stops.seq, [b.fromSeq, b.toSeq]))),
    database
      .select({ id: bookingPassengers.id, name: bookingPassengers.name, age: bookingPassengers.age, gender: bookingPassengers.gender })
      .from(bookingPassengers)
      .where(eq(bookingPassengers.bookingId, b.id))
      .orderBy(asc(bookingPassengers.sort), asc(bookingPassengers.id)),
    database
      .select({ passengerId: bookingItems.passengerId, seatLabel: bookingItems.seatLabel, fromSeq: bookingItems.fromSeq })
      .from(bookingItems)
      .where(eq(bookingItems.bookingId, b.id))
      .orderBy(asc(bookingItems.fromSeq), asc(bookingItems.id)),
  ]);
  const stopAt = (seq: number): TicketStop => {
    const s = stopRows.find((r) => r.seq === seq);
    return { city: s?.city ?? '', point: s?.point ?? '', at: new Date(b.departAt.getTime() + (s?.minutes ?? 0) * MIN) };
  };
  return {
    code: b.code,
    status: b.status,
    trip: { routeName: b.routeName, busCode: b.busCode, busName: b.busName, departAt: b.departAt },
    board: stopAt(b.fromSeq),
    drop: stopAt(b.toSeq),
    passengers: people.map((p) => ({
      name: p.name,
      age: p.age,
      gender: p.gender,
      seats: [...new Set(items.filter((i) => i.passengerId === p.id).map((i) => i.seatLabel))],
    })),
    totalPaise: b.totalPaise,
    phoneMasked: maskPhone(b.phone),
    issuedAt: b.confirmedAt,
  };
}
