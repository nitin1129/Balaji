import { and, asc, count, desc, eq, gt, inArray, ne } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import {
  bookingEvents,
  bookings,
  buses,
  enquiries,
  enquiryEvents,
  stops,
  trips,
  users,
  type EnquiryPassenger,
  type EnquirySeat,
  type EnquiryStatus,
} from '@/lib/db/schema';
import { canCancel, checkPassenger } from '@/lib/domain/enquiry';
import { MAX_ROUTE_MINUTES } from '@/lib/domain/routes';
import { notOnSale, onSale, type Settings } from '@/lib/domain/settings';
import { getSettings } from '@/lib/server/settings';
import { logActivity } from '@/lib/server/activity';
import { OPEN_ENQUIRY } from '@/lib/server/enquiry-close';
import { routingFor } from '@/lib/server/enquiry-queue';
import { noticeNewEnquiry } from '@/lib/server/notifications';
import { enquiryBookings } from '@/lib/server/enquiry-desk';
import { lapseRequests, lockTripForSeats, removeLegs, seatTransaction } from '@/lib/server/holds';
import { getTripSeatMap, TripMapError } from '@/lib/server/seatmap';
import { BAD_EMAIL, BAD_PHONE, isEmail, normalizeEmail, normalizePhone } from '@/lib/server/users';

/* A customer's enquiries: asking for seats on one trip, for one part of its route, with who travels
   and how to reach them. Sending one never holds a seat (an agent or the ticket team holds them when
   they pick it up, in step 5). Everything the browser sent is checked again here, inside one
   transaction: the trip, the seats for that part, the passengers, the phone, and the prices, which
   are always worked out here (the same seat map the customer saw), never taken from the client. */

export type EnquiryInput = {
  tripId: number;
  fromSeq: number;
  toSeq: number;
  /** Seat labels, as picked on the map. */
  seats: string[];
  /** One per seat; an age may arrive as text from the form. */
  passengers: { name: string; age: number | string; gender: string }[];
  phone: string;
  email?: string | null;
};

/** Field names: seats, passengers, passenger.<i>.name|age|gender, phone, email, form. */
export type EnquiryErrors = Record<string, string>;

export class EnquiryError extends Error {
  constructor(
    public fields: EnquiryErrors,
    /** A duplicate: the enquiry already sent. */
    public existingId?: number,
    /** Over a limit: the form offers My trips, where one can be cancelled. */
    public myTrips?: boolean,
  ) {
    super(Object.values(fields)[0] ?? 'Not sent');
    this.name = 'EnquiryError';
  }
}

/** A second press within this long, for the same seats on the same trip and part, is the same enquiry. */
export const DUPLICATE_WINDOW_MS = 60_000;

/*
 * The limits on one customer (seats in one enquiry, open enquiries for one trip, open ones for trips
 * still to come, sent in a day) are the admin's: Settings (enquiryMax...), read with each send.
 */
type Limits = Pick<Settings, 'enquiryMaxSeats' | 'enquiryMaxOpenPerTrip' | 'enquiryMaxOpenAhead' | 'enquiryMaxPerDay' | 'bookAheadDays'>;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const DAY_MS = 86_400_000;

const NOT_A_CUSTOMER = 'Log in with a customer account to send an enquiry.';
const NOT_FOUND = 'We could not find that enquiry.';

const whole = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : Number.NaN);
const parseJson = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

/** The seat labels as sent: a list of 1 to `max` labels, each once (case does not matter). */
function readSeats(value: unknown, max: number): { labels: string[] } | { error: string } {
  if (!Array.isArray(value) || value.length === 0) return { error: 'Pick at least one seat on the map.' };
  if (value.length > max) return { error: `One enquiry can ask for at most ${plural(max, 'seat', 'seats')}.` };
  const labels: string[] = [];
  for (const v of value) {
    const label = typeof v === 'string' ? v.trim().toUpperCase().slice(0, 16) : '';
    if (!label) return { error: 'Pick at least one seat on the map.' };
    if (labels.includes(label)) return { error: `${label} is in the list twice.` };
    labels.push(label);
  }
  return { labels };
}

/**
 * Send an enquiry for an active customer. Throws EnquiryError with readable field errors when
 * anything is wrong; nothing is written then. Returns the new enquiry's id.
 */
export async function createEnquiry(
  input: EnquiryInput,
  customerId: number,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ id: number }> {
  const f = (input !== null && typeof input === 'object' ? input : {}) as Partial<EnquiryInput>;
  const errors: EnquiryErrors = {};

  const limits: Limits = await getSettings(database);
  const seatsRead = readSeats(f.seats, limits.enquiryMaxSeats);
  if ('error' in seatsRead) errors.seats = seatsRead.error;
  const labels = 'labels' in seatsRead ? seatsRead.labels : [];

  const people: EnquiryPassenger[] = [];
  if (!Array.isArray(f.passengers) || (labels.length > 0 && f.passengers.length !== labels.length) || f.passengers.length > limits.enquiryMaxSeats) {
    errors.passengers = labels.length ? `Add one passenger for each seat: ${labels.length} in all.` : 'Add one passenger for each seat.';
  } else {
    f.passengers.forEach((p, i) => {
      const r = checkPassenger(p);
      if (r.ok) people.push(r.value);
      else for (const [k, msg] of Object.entries(r.errors)) errors[`passenger.${i}.${k}`] = msg;
    });
  }

  const phone = normalizePhone(typeof f.phone === 'string' ? f.phone.slice(0, 40) : '');
  if (!phone) errors.phone = BAD_PHONE;
  const rawEmail = typeof f.email === 'string' ? normalizeEmail(f.email) : '';
  if (rawEmail && !isEmail(rawEmail)) errors.email = BAD_EMAIL;

  if (Object.keys(errors).length) throw new EnquiryError(errors);

  return database.transaction(async (tx) => {
    // the customer's own row, locked: two presses at the same moment queue here, so the second
    // one sees the first and is refused as a duplicate
    const [me] = Number.isSafeInteger(customerId) && customerId > 0
      ? await tx.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, customerId)).for('update')
      : [];
    if (!me || me.role !== 'customer' || me.status !== 'active') throw new EnquiryError({ form: NOT_A_CUSTOMER });

    // the trip's row, locked next: enquiries for one trip (and, from step 5, staff holds) take turns.
    // Both locks come before any plain read, so this transaction's snapshot is taken after them and
    // the reads below (the seats too) see everything committed before it got its turn
    const tripId = whole(f.tripId) || 0;
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).for('update');

    // plain reads, never FOR UPDATE: the customer's row lock above already queues one customer's
    // sends, and gap locks here would make two different customers deadlock on the insert below
    const fromSeq = whole(f.fromSeq);
    const toSeq = whole(f.toSeq);
    const since = new Date(now.getTime() - DUPLICATE_WINDOW_MS);
    const recent = await tx
      .select({ id: enquiries.id, seats: enquiries.seats, fromSeq: enquiries.fromSeq, toSeq: enquiries.toSeq })
      .from(enquiries)
      .where(and(eq(enquiries.customerId, customerId), eq(enquiries.tripId, tripId), ne(enquiries.status, 'cancelled'), gt(enquiries.createdAt, since)));
    const twin = recent.find((r) => r.fromSeq === fromSeq && r.toSeq === toSeq && sameSet(parseJson<EnquirySeat[]>(r.seats).map((s) => s.label), labels));
    if (twin) throw new EnquiryError({ form: 'You sent this enquiry a moment ago. It is in My trips.' }, twin.id);

    await checkLimits(customerId, tripId, now, tx, limits);

    // the trip and its seats as they are right now (seatState for this part, at `now`: an expired
    // hold is free; a live hold or request is not), with this part's prices: the map the customer saw
    let map;
    try {
      map = await getTripSeatMap(whole(f.tripId), whole(f.fromSeq), whole(f.toSeq), now, tx);
    } catch (error) {
      if (error instanceof TripMapError) throw new EnquiryError({ form: error.message });
      throw error;
    }
    // seats are on sale up to the admin's days ahead (Settings: bookAheadDays), by the India day the passenger boards
    if (!onSale(map.trip.boardAt, now, limits.bookAheadDays)) throw new EnquiryError({ form: notOnSale(now, limits.bookAheadDays) });

    const byLabel = new Map(map.seats.map((s) => [s.label.toUpperCase(), s]));
    const asked: EnquirySeat[] = [];
    for (const label of labels) {
      const s = byLabel.get(label);
      const why = !s
        ? `${label} is not a seat on this bus.`
        : s.state === 'quota'
          ? `${s.label} is kept for passengers who board on the way. Pick another seat.`
          : s.state === 'booked'
            ? `${s.label} is booked for your part of the trip. Pick another seat.`
            : s.state === 'held'
              ? `${s.label} is on hold for someone right now. Pick another seat.`
              : null;
      if (why) throw new EnquiryError({ seats: why });
      const partly = s!.state === 'partly';
      asked.push({
        label: s!.label,
        seatClass: s!.seatClass,
        farePaise: s!.farePaise,
        partly,
        ...(partly ? { freeFrom: s!.freeFromSeq, freeTo: s!.freeToSeq } : {}),
        // a partly free seat is a request to the conductor (spec section 3): its price holds only if they agree
        fareProvisional: partly,
      });
    }

    const totalPaise = asked.reduce((sum, s) => sum + (s.farePaise ?? 0), 0);
    // step 6 routing: the agents of the boarding or drop city first, or straight to the team
    const routing = await routingFor(map.trip.id, map.trip.fromSeq, map.trip.toSeq, (f as { route?: unknown }).route === 'team' ? 'team' : 'agents', now, tx);
    const [res] = await tx.insert(enquiries).values({
      customerId,
      tripId: map.trip.id,
      fromSeq: map.trip.fromSeq,
      toSeq: map.trip.toSeq,
      seats: asked,
      seaterCount: asked.filter((s) => s.seatClass === 'seater').length,
      sleeperCount: asked.filter((s) => s.seatClass !== 'seater').length,
      passengers: people,
      contactPhone: phone!,
      email: rawEmail || null,
      totalPaise,
      surchargePercent: map.trip.surchargePercent,
      surchargeRuleId: map.trip.surchargeRuleId,
      surchargeName: map.trip.surchargeName,
      status: 'sent',
      createdAt: now,
      route: routing.route,
      teamAt: routing.teamAt,
    });
    const id = Number(res.insertId);
    await tx.insert(enquiryEvents).values({ enquiryId: id, kind: 'sent', byUser: customerId, createdAt: now });
    await noticeNewEnquiry(id, routing, tx);
    await logActivity(
      customerId,
      'send_enquiry',
      'enquiry',
      id,
      { tripId: map.trip.id, fromSeq: map.trip.fromSeq, toSeq: map.trip.toSeq, seats: asked.map((s) => s.label), seatCount: asked.length, busCode: map.bus.code, totalPaise },
      tx,
    );
    return { id };
  });
}

/**
 * The limits on one customer, read inside createEnquiry's transaction after the customer's row lock
 * (so two sends of theirs count one after the other): open enquiries for this trip, open ones whose
 * bus has not yet reached their boarding stop, and every one sent in the last 24 hours.
 */
async function checkLimits(customerId: number, tripId: number, now: Date, tx: DbOrTx, limits: Limits): Promise<void> {
  const { enquiryMaxOpenPerTrip: perTrip, enquiryMaxOpenAhead: ahead, enquiryMaxPerDay: perDay } = limits;
  const over = (text: string) => new EnquiryError({ form: `${text} Cancel one in My trips to send another.` }, undefined, true);
  const open = await tx
    .select({ tripId: enquiries.tripId, fromSeq: enquiries.fromSeq, routeId: trips.routeId, departAt: trips.departAt })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .where(
      and(
        eq(enquiries.customerId, customerId),
        inArray(enquiries.status, [...OPEN_ENQUIRY]),
        eq(trips.status, 'scheduled'),
        // a trip that left more than the longest route ago has reached every stop
        gt(trips.departAt, new Date(now.getTime() - MAX_ROUTE_MINUTES * MIN)),
      ),
    );
  if (open.filter((e) => e.tripId === tripId).length >= perTrip) {
    throw over(`You already have ${plural(perTrip, 'open enquiry', 'open enquiries')} for this bus.`);
  }
  if (open.length >= ahead) {
    // still to come: the bus has not yet reached the boarding stop
    const routeIds = [...new Set(open.map((e) => e.routeId))];
    const stopRows = await tx
      .select({ routeId: stops.routeId, seq: stops.seq, minutes: stops.minutesFromStart })
      .from(stops)
      .where(inArray(stops.routeId, routeIds));
    const boardAt = (e: (typeof open)[number]) =>
      e.departAt.getTime() + (stopRows.find((s) => s.routeId === e.routeId && s.seq === e.fromSeq)?.minutes ?? 0) * MIN;
    if (open.filter((e) => boardAt(e) > now.getTime()).length >= ahead) {
      throw over(`You have ${plural(ahead, 'open enquiry', 'open enquiries')} for trips still to come.`);
    }
  }
  const [{ n }] = await tx
    .select({ n: count() })
    .from(enquiries)
    .where(and(eq(enquiries.customerId, customerId), gt(enquiries.createdAt, new Date(now.getTime() - DAY_MS))));
  if (Number(n) >= perDay) {
    throw new EnquiryError(
      { form: `You have sent ${plural(perDay, 'enquiry', 'enquiries')} in the last 24 hours, the most for one day. Try again later, and follow the ones you sent in My trips.` },
      undefined,
      true,
    );
  }
}

/* ---------- reading them back ---------- */

export type MyEnquiryCard = {
  id: number;
  tripId: number;
  status: EnquiryStatus;
  createdAt: Date;
  seats: string[];
  passengerCount: number;
  totalPaise: number;
  /** Seats sent without a fare (none on the route for that part): "plus 1 seat with fare on request". */
  unpriced: number;
  /** A part-way seat is in it: its price holds only if the conductor agrees. */
  provisional: boolean;
  fromSeq: number;
  toSeq: number;
  fromCity: string;
  fromPoint: string;
  toCity: string;
  toPoint: string;
  /** At the customer's boarding and drop stops (UTC instants). */
  boardAt: Date;
  dropAt: Date;
  busName: string;
  busCode: string;
  /** A cancelled trip puts the enquiry under Earlier, whatever its own status. */
  tripStatus: 'scheduled' | 'cancelled' | 'departed';
  /** Seats held for it: until when (step 5). */
  heldUntil?: Date | null;
  /** Ticketed: the ticket's address, /t/<token> (step 5). */
  ticketPath?: string | null;
};

export type MyEnquiry = MyEnquiryCard & {
  seatList: EnquirySeat[];
  passengers: EnquiryPassenger[];
  contactPhone: string;
  email: string | null;
  surchargePercent: number;
  events: { kind: string; text: string | null; byUser: number | null; at: Date }[];
};

const MIN = 60_000;

const cardColumns = {
  id: enquiries.id,
  tripId: enquiries.tripId,
  status: enquiries.status,
  createdAt: enquiries.createdAt,
  seats: enquiries.seats,
  passengers: enquiries.passengers,
  totalPaise: enquiries.totalPaise,
  fromSeq: enquiries.fromSeq,
  toSeq: enquiries.toSeq,
  contactPhone: enquiries.contactPhone,
  email: enquiries.email,
  surchargePercent: enquiries.surchargePercent,
  routeId: trips.routeId,
  departAt: trips.departAt,
  tripStatus: trips.status,
  busName: buses.name,
  busCode: buses.code,
};

type Row = { [K in keyof typeof cardColumns]: unknown } & {
  id: number;
  tripId: number;
  status: EnquiryStatus;
  createdAt: Date;
  totalPaise: number;
  fromSeq: number;
  toSeq: number;
  routeId: number;
  departAt: Date;
  busName: string;
  busCode: string;
};

/** The enquiries' rows with their boarding and drop stops, in words. Two queries, however many. */
async function withStops(rows: Row[], database: DbOrTx) {
  const routeIds = [...new Set(rows.map((r) => r.routeId))];
  const stopRows = routeIds.length
    ? await database
        .select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, point: stops.point, minutesFromStart: stops.minutesFromStart })
        .from(stops)
        .where(inArray(stops.routeId, routeIds))
    : [];
  const stopOf = (routeId: number, seq: number) => stopRows.find((s) => s.routeId === routeId && s.seq === seq);
  return rows.map((r) => {
    const from = stopOf(r.routeId, r.fromSeq);
    const to = stopOf(r.routeId, r.toSeq);
    const seatList = parseJson<EnquirySeat[]>(r.seats);
    const passengers = parseJson<EnquiryPassenger[]>(r.passengers);
    const card: MyEnquiryCard = {
      id: r.id,
      tripId: r.tripId,
      status: r.status,
      createdAt: r.createdAt,
      seats: seatList.map((s) => s.label),
      passengerCount: passengers.length,
      totalPaise: r.totalPaise,
      unpriced: seatList.filter((s) => s.farePaise === null).length,
      provisional: seatList.some((s) => s.fareProvisional),
      fromSeq: r.fromSeq,
      toSeq: r.toSeq,
      fromCity: from?.city ?? 'Boarding stop',
      fromPoint: from?.point ?? '',
      toCity: to?.city ?? 'Drop stop',
      toPoint: to?.point ?? '',
      boardAt: new Date(r.departAt.getTime() + (from?.minutesFromStart ?? 0) * MIN),
      dropAt: new Date(r.departAt.getTime() + (to?.minutesFromStart ?? 0) * MIN),
      busName: r.busName,
      busCode: r.busCode,
      tripStatus: r.tripStatus as MyEnquiryCard['tripStatus'],
    };
    return { card, seatList, passengers, row: r };
  });
}

/** A customer's own enquiries, newest first. */
export async function listMyEnquiries(customerId: number, database: DbOrTx = appDb): Promise<MyEnquiryCard[]> {
  if (!Number.isSafeInteger(customerId) || customerId <= 0) return [];
  const rows = (await database
    .select(cardColumns)
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(eq(enquiries.customerId, customerId))
    .orderBy(desc(enquiries.createdAt), desc(enquiries.id))
    .limit(200)) as Row[];
  const [cards, live] = await Promise.all([withStops(rows, database), enquiryBookings(rows.map((r) => r.id), database)]);
  return cards.map((x) => ({ ...x.card, heldUntil: live.get(x.card.id)?.heldUntil ?? null, ticketPath: live.get(x.card.id)?.ticketPath ?? null }));
}

/** One of the customer's own enquiries with its events, or null (someone else's looks the same as none). */
export async function getMyEnquiry(id: number, customerId: number, database: DbOrTx = appDb): Promise<MyEnquiry | null> {
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(customerId) || customerId <= 0) return null;
  const rows = (await database
    .select(cardColumns)
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(eq(enquiries.id, id), eq(enquiries.customerId, customerId)))
    .limit(1)) as Row[];
  if (!rows.length) return null;
  const [[x], live, events] = await Promise.all([
    withStops(rows, database),
    enquiryBookings([id], database),
    database
      .select({ kind: enquiryEvents.kind, text: enquiryEvents.text, byUser: enquiryEvents.byUser, at: enquiryEvents.createdAt })
      .from(enquiryEvents)
      .where(eq(enquiryEvents.enquiryId, id))
      .orderBy(asc(enquiryEvents.createdAt), asc(enquiryEvents.id)),
  ]);
  return {
    ...x.card,
    heldUntil: live.get(id)?.heldUntil ?? null,
    ticketPath: live.get(id)?.ticketPath ?? null,
    seatList: x.seatList,
    passengers: x.passengers,
    contactPhone: x.row.contactPhone as string,
    email: (x.row.email as string | null) ?? null,
    surchargePercent: x.row.surchargePercent as number,
    events,
  };
}

/** The customer cancels their own enquiry, at any stage before the ticket. Logged as an event. */
export async function cancelMyEnquiry(id: number, customerId: number, database: DbOrTx = appDb, now: Date = new Date()): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(customerId) || customerId <= 0) throw new EnquiryError({ form: NOT_FOUND });
  // seats held for it: those are let go in the same transaction, in the seat lock order
  const [peek] = await database
    .select({ status: enquiries.status, tripId: enquiries.tripId })
    .from(enquiries)
    .where(and(eq(enquiries.id, id), eq(enquiries.customerId, customerId)))
    .limit(1);
  if (!peek) throw new EnquiryError({ form: NOT_FOUND });
  if (HOLDING.includes(peek.status)) return cancelWithHold(id, customerId, peek.tripId, database, now);
  try {
    await database.transaction(async (tx) => {
      // the enquiry's row alone is locked: a trip being cancelled locks its bus and trip and then its
      // enquiries, so locking the trip here, after the enquiry, could deadlock with it
      const row = await lockedForCancel(id, customerId, now, tx);
      // seats were held for it since the peek: start again on the seat path
      if (HOLDING.includes(row.status)) throw new HeldMeanwhile();
      await closeIt(id, customerId, row, now, tx);
    });
  } catch (error) {
    if (error instanceof HeldMeanwhile) return cancelWithHold(id, customerId, peek.tripId, database, now);
    throw error;
  }
}

/** Statuses with seats held for the enquiry (or about to be paid for). */
const HOLDING: readonly EnquiryStatus[] = ['seats_held', 'payment_check'];

class HeldMeanwhile extends Error {}

type CancelRow = { status: EnquiryStatus; seats: unknown; busCode: string };

/** The customer's enquiry, locked, checked that it can be cancelled now. */
async function lockedForCancel(id: number, customerId: number, now: Date, tx: DbOrTx): Promise<CancelRow> {
  const [mine] = await tx
    .select({ status: enquiries.status, tripId: enquiries.tripId, fromSeq: enquiries.fromSeq, seats: enquiries.seats })
    .from(enquiries)
    .where(and(eq(enquiries.id, id), eq(enquiries.customerId, customerId)))
    .for('update');
  if (!mine) throw new EnquiryError({ form: NOT_FOUND });
  const [trip] = await tx
    .select({ routeId: trips.routeId, departAt: trips.departAt, busCode: buses.code })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(eq(trips.id, mine.tripId))
    .limit(1);
  if (!trip) throw new EnquiryError({ form: NOT_FOUND });
  if (mine.status === 'cancelled') throw new EnquiryError({ form: 'This enquiry is already cancelled.' });
  if (mine.status === 'ticketed') throw new EnquiryError({ form: 'Your ticket is issued, so this can’t be cancelled here. Ask our team to cancel the ticket.' });
  if (!canCancel(mine.status)) throw new EnquiryError({ form: 'This enquiry is closed.' });
  const [board] = await tx
    .select({ minutes: stops.minutesFromStart })
    .from(stops)
    .where(and(eq(stops.routeId, trip.routeId), eq(stops.seq, mine.fromSeq)))
    .limit(1);
  if (trip.departAt.getTime() + (board?.minutes ?? 0) * MIN <= now.getTime()) throw new EnquiryError({ form: 'This bus has already left, so there is nothing to cancel.' });
  return { status: mine.status, seats: mine.seats, busCode: trip.busCode };
}

async function closeIt(id: number, customerId: number, row: CancelRow, now: Date, tx: DbOrTx, released: string[] = []): Promise<void> {
  await tx.update(enquiries).set({ status: 'cancelled' }).where(eq(enquiries.id, id));
  await tx.insert(enquiryEvents).values({ enquiryId: id, kind: 'cancelled', text: 'Cancelled by you', byUser: customerId, createdAt: now });
  await logActivity(
    customerId,
    'cancel_enquiry',
    'enquiry',
    id,
    { from: row.status, seatCount: parseJson<EnquirySeat[]>(row.seats).length, busCode: row.busCode, ...(released.length ? { released } : {}) },
    tx,
  );
}

/**
 * Cancel an enquiry that has seats held: in one seat transaction, in the lock order (bus, route, the
 * customer, trip, enquiry, bookings), every held booking of it is let go (its legs removed, its
 * requests lapsed) and the enquiry cancelled. The seats are free the moment it commits.
 */
async function cancelWithHold(id: number, customerId: number, tripId: number, database: DbOrTx, now: Date): Promise<void> {
  await seatTransaction(database, async (tx) => {
    await lockTripForSeats(tripId, tx, [customerId]);
    const row = await lockedForCancel(id, customerId, now, tx);
    const held = await tx
      .select({ id: bookings.id, code: bookings.code })
      .from(bookings)
      .where(and(eq(bookings.enquiryId, id), eq(bookings.status, 'held')))
      .orderBy(asc(bookings.id))
      .for('update');
    for (const b of held) {
      await lapseRequests(b.id, now, tx, 'The customer cancelled');
      await removeLegs(tx, { bookingId: b.id });
      await tx.update(bookings).set({ status: 'released' }).where(eq(bookings.id, b.id));
      await tx.insert(bookingEvents).values({ bookingId: b.id, kind: 'released', text: 'The customer cancelled the enquiry', byUser: customerId, createdAt: now });
    }
    await closeIt(
      id,
      customerId,
      row,
      now,
      tx,
      held.map((b) => b.code),
    );
  });
}
