import { randomBytes } from 'node:crypto';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { MySqlTransaction } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import {
  bookingEvents,
  bookingItems,
  bookingPassengers,
  bookings,
  enquiries,
  enquiryEvents,
  fares,
  seatLegSteps,
  seatLegs,
  seatRequests,
  seats,
  stops,
  surcharges,
  trips,
  users,
} from '@/lib/db/schema';
import {
  STAFF_MAX_SEATS,
  cleanUtr,
  escalatesAt,
  holdEndsAt,
  legSteps,
  newBookingCode,
  remainderOf,
  sellWindow,
  type BookingChannel,
  type BookingStatus,
} from '@/lib/domain/booking';
import { checkPassenger, type Passenger } from '@/lib/domain/enquiry';
import { seatClassOf, type FareRow, type SeatClass, type Surcharge } from '@/lib/domain/fares';
import { boardingDateKey, partFare } from '@/lib/domain/pricing';
import { seatState, type Leg } from '@/lib/domain/segments';
import type { SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { OPEN_ENQUIRY } from '@/lib/server/enquiry-close';
import { lockBus, lockRoute } from '@/lib/server/schedules';
import { logError } from '@/lib/server/log';
import { formatIstTime } from '@/lib/format';
import { getSettings } from '@/lib/server/settings';
import { expirePayRequests, settlePayRequest } from '@/lib/server/pay';
import { BAD_EMAIL, BAD_PHONE, duplicateKey, isEmail, normalizeEmail, normalizePhone } from '@/lib/server/users';

/* Holding and selling seats: no double booking, ever, enforced by the database itself.

   Every write that places or removes seat legs runs in a seatTransaction (READ COMMITTED: each read
   sees what is committed now, and scans take no gap locks) and takes its locks in one order:
   bus (FOR UPDATE) → route (FOR SHARE) → people (the users rows the write points at, FOR SHARE) →
   trip (FOR UPDATE) → enquiry → booking → seat request → seat legs and their steps. The trip lock
   makes every seller of one trip take turns, so the overlap check in code sees everything and gives a
   readable message ("S1 was just taken..."). Under it, each live leg writes one seat_leg_steps row per
   stop step it covers, and the step table's key (trip_id, seat_id, step) refuses any overlap that got
   past the code: a duplicate key becomes the same readable message.

   Rules for any code that touches seat legs (here, and tasks to come):
   - start with seatTransaction(db, ...) and lockTripForSeats(tripId, tx, people) before anything else;
     a seat write nested in any other kind of transaction throws;
   - call releaseExpired(tripId, now, tx) before checking or placing legs;
   - never UPDATE a leg's from_seq or to_seq: its steps would no longer match. Remove it (removeLegs)
     and place it again (placeLeg). Changing `kind` or `expires_at` is fine.

   Errors anyone can fix are BookingErrors with a message per field (seats, form, phone, email, utr,
   passenger.<i>.name|age|gender, agentId, enquiryId); nothing is written then. */

export class BookingError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Not saved');
    this.name = 'BookingError';
  }
}

function fail(field: string, message: string): never {
  throw new BookingError({ [field]: message });
}

const MIN = 60_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);

const NO_TRIP = 'We could not find that trip.';
const NO_BOOKING = 'We could not find that booking.';
const NOT_STAFF = 'Only the admin, the ticket team and the trip’s conductor sell seats.';
const NOT_YOUR_TRIP = 'You are not the conductor of this trip, so you can’t sell its seats.';
const TAKEN = (label: string) => `${label} was just taken for part of that trip. Pick another seat.`;
export const QUOTA = (label: string) => `Kept for the conductor: ${label} is sold on the road by the trip’s conductor. Pick another seat.`;
const UTR_USED = (code: string) => `That UPI reference was already used for ${code}.`;
/** A passenger's seat for the part, plus at most two for the rest of their way (the ledger ruling). */
export const MAX_EXTRA_SEATS = 2;

/** Hooks run inside the confirming transaction, after the booking is confirmed: the ticket messages (task 4), commission (step 7). */
export const onConfirmed: ((bookingId: number, tx: DbOrTx) => Promise<void>)[] = [];

/**
 * A Bus Radio line in the enquiry's customer chat, inside the seat transaction (chat rows come after
 * the rows they belong to). Imported when used: chat.ts reaches back to this module through
 * notifications and commission, whose `onConfirmed.push` would otherwise run before this file has.
 */
async function systemLine(enquiryId: number, body: string, tx: DbOrTx): Promise<void> {
  const { postSystem } = await import('@/lib/server/chat');
  await postSystem(enquiryId, 'customer', body, tx);
}

/** The transactions (and their savepoints) seatTransaction opened: only these may lock a trip for seats. */
const SEAT_TXS = new WeakSet<object>();
/**
 * Deadlock found: the whole transaction is tried again. Not a lock wait timeout (1205): that one has
 * already waited LOCK_WAIT_SECONDS, and trying again would make staff wait as long once more; it is
 * answered with BUSY instead. (A deadlock inside a nested seat transaction can reach here as 1305,
 * "savepoint does not exist", once MySQL has rolled the whole transaction back; not retried either.)
 */
const RETRY_ERRNO = new Set([1213]);
const ERRNO_LOCK_WAIT = 1205;
/** How long a seat write waits for a row lock before giving up (MySQL's own default is 50 s). */
const LOCK_WAIT_SECONDS = 10;
export const BUSY = 'Those seats are busy right now. Try again.';
const RETRIES = 2;
/** Binary logging in STATEMENT format refuses READ COMMITTED writes. */
const ERRNO_BINLOG_STATEMENT = 1665;
export const BINLOG_STATEMENT = 'Seat writes need binlog_format ROW or MIXED; this server has STATEMENT';

/** The MySQL error number somewhere in an error's causes (Drizzle wraps the driver's error). */
function errnoOf(error: unknown): number | null {
  for (let e: unknown = error, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const n = (e as { errno?: unknown }).errno;
    if (typeof n === 'number') return n;
  }
  return null;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A transaction for seat writes: READ COMMITTED, so reads after the trip lock see everything committed
 * before it, and range scans take no gap locks (two trips' sellers never block each other).
 *
 * At the top it waits at most LOCK_WAIT_SECONDS for any row lock (set on the session as the
 * transaction starts; the pooled connection keeps that shorter wait). It is tried up to 3 times in
 * all when MySQL picks it as a deadlock victim (a short, jittered pause between): everything in it
 * rolled back, so running `fn` again is safe as long as `fn` only writes to the database. A lock wait
 * that times out is not tried again: it becomes a BookingError, BUSY. Inside another seat transaction
 * it is a savepoint; inside any other transaction it throws (that transaction's isolation and lock
 * order are unknown).
 */
export async function seatTransaction<T>(database: DbOrTx, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
  if (database instanceof MySqlTransaction) {
    if (!SEAT_TXS.has(database)) {
      throw new Error('seatTransaction: a seat write was started inside a transaction that is not a seat transaction. Start it with seatTransaction(db, ...) at the top.');
    }
    return database.transaction(async (tx) => {
      SEAT_TXS.add(tx);
      return fn(tx);
    });
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await (database as typeof appDb).transaction(
        async (tx) => {
          SEAT_TXS.add(tx);
          await tx.execute(sql.raw(`SET SESSION innodb_lock_wait_timeout = ${LOCK_WAIT_SECONDS}`));
          return fn(tx);
        },
        { isolationLevel: 'read committed' },
      );
    } catch (error) {
      const errno = errnoOf(error);
      if (errno === ERRNO_BINLOG_STATEMENT) {
        logError(BINLOG_STATEMENT, error);
        throw new Error(BINLOG_STATEMENT);
      }
      if (errno !== null && RETRY_ERRNO.has(errno) && attempt < RETRIES) {
        await pause(20 * (attempt + 1) + Math.floor(Math.random() * 40));
        continue;
      }
      if (errno === ERRNO_LOCK_WAIT) {
        logError('A seat write waited too long for a lock', error);
        throw new BookingError({ form: BUSY });
      }
      throw error;
    }
  }
}

/* ---------- the trip, locked ---------- */

export type TripStopRow = { seq: number; city: string; point: string; minutesFromStart: number };

export type LockedTrip = {
  id: number;
  busId: number;
  busCode: string;
  busActive: boolean;
  routeId: number;
  routeName: string;
  departAt: Date;
  status: 'scheduled' | 'cancelled' | 'departed';
  /** The trip's own conductor (trips.conductor_id), the only conductor who may sell on it. */
  conductorId: number | null;
  stops: TripStopRow[];
};

/**
 * Lock a trip for a seat write, in the lock order: its bus (FOR UPDATE), its route and stops (FOR
 * SHARE), the `people` (users rows the write will point at: who sells, the agent, the customer; FOR
 * SHARE, lowest id first), then the trip row (FOR UPDATE). People come before the trip because a
 * customer sending an enquiry holds their own row and then waits for the trip: a foreign key check on
 * that row after the trip lock would deadlock with them. Throws a BookingError when there is no such
 * trip; checks nothing else (whether it may be sold is the caller's question). Only inside a
 * seatTransaction.
 */
export async function lockTripForSeats(tripId: number, tx: DbOrTx, people: (number | null | undefined)[] = []): Promise<LockedTrip> {
  if (!SEAT_TXS.has(tx)) throw new Error('lockTripForSeats: call it inside seatTransaction(db, ...).');
  if (!isId(tripId)) fail('form', NO_TRIP);
  // which bus and route to lock first (a trip never changes either)
  const [peek] = await tx.select({ busId: trips.busId, routeId: trips.routeId }).from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!peek) fail('form', NO_TRIP);
  const bus = await lockBus(peek.busId, tx);
  const route = await lockRoute(peek.routeId, tx);
  const who = [...new Set(people.filter(isId))].sort((a, b) => a - b);
  if (who.length) await tx.select({ id: users.id }).from(users).where(inArray(users.id, who)).orderBy(asc(users.id)).for('share');
  const [t] = await tx
    .select({ id: trips.id, busId: trips.busId, routeId: trips.routeId, departAt: trips.departAt, status: trips.status, conductorId: trips.conductorId })
    .from(trips)
    .where(eq(trips.id, tripId))
    .for('update');
  if (!t || !bus || !route) fail('form', NO_TRIP);
  const stopRows = await tx
    .select({ seq: stops.seq, city: stops.city, point: stops.point, minutesFromStart: stops.minutesFromStart })
    .from(stops)
    .where(eq(stops.routeId, t.routeId))
    .orderBy(asc(stops.seq));
  return {
    id: t.id,
    busId: t.busId,
    busCode: bus!.code,
    busActive: Boolean(bus!.isActive),
    routeId: t.routeId,
    routeName: route!.name,
    departAt: t.departAt,
    status: t.status,
    conductorId: t.conductorId,
    stops: stopRows,
  };
}

const stopAt = (trip: LockedTrip, seq: number) => trip.stops.find((s) => s.seq === seq);
export const cityAt = (trip: LockedTrip, seq: number) => stopAt(trip, seq)?.city ?? `stop ${seq + 1}`;
export const atStop = (trip: LockedTrip, seq: number) => new Date(trip.departAt.getTime() + (stopAt(trip, seq)?.minutesFromStart ?? 0) * MIN);
export const partWords = (trip: LockedTrip, from: number, to: number) => `${cityAt(trip, from)} to ${cityAt(trip, to)}`;

/** Who sells here, or a refusal: admin and team on any trip, a conductor only on the trip he works. */
function sellerRole(actor: SessionUser, trip: LockedTrip): BookingChannel {
  if (actor?.role === 'admin' || actor?.role === 'team') return actor.role;
  if (actor?.role === 'conductor') {
    if (trip.conductorId !== actor.id) fail('form', NOT_YOUR_TRIP);
    return 'conductor';
  }
  return fail('form', NOT_STAFF);
}

/**
 * The trip runs and this seller may still sell this part of it now. `cutoffMinutes` (Settings:
 * saleCutoffMinutes) closes admin and team sales that long before boarding; the trip's conductor
 * never. Taking the payment for seats already held is not a new sale: confirmBooking passes 0.
 */
export function checkSellable(trip: LockedTrip, role: BookingChannel, fromSeq: number, toSeq: number, now: Date, cutoffMinutes = 0): void {
  if (trip.status === 'cancelled') fail('form', 'This trip has been cancelled.');
  if (!trip.busActive) fail('form', `${trip.busCode} is not in service, so its seats can’t be sold.`);
  if (trip.status === 'departed' && role !== 'conductor') fail('form', `This bus has already left ${cityAt(trip, fromSeq)}.`);
  // On purpose: the trip's own conductor may sell a part whose boarding stop the bus has already
  // passed (a passenger picked up by the road, on board), until the bus reaches the drop stop.
  const boardAt = atStop(trip, fromSeq);
  if (!sellWindow(role, boardAt, atStop(trip, toSeq), now, cutoffMinutes)) {
    if (role === 'conductor') fail('form', `This bus has already reached ${cityAt(trip, toSeq)}.`);
    if (boardAt.getTime() > now.getTime()) {
      fail('form', `Sales close ${cutoffMinutes} ${cutoffMinutes === 1 ? 'minute' : 'minutes'} before boarding. This bus boards at ${cityAt(trip, fromSeq)} at ${formatIstTime(boardAt)}.`);
    }
    fail('form', `This bus has already left ${cityAt(trip, fromSeq)}.`);
  }
}

/* ---------- legs and their steps ---------- */

export type LegInput = {
  tripId: number;
  seatId: number;
  /** For the message when the seat turns out to be taken. */
  seatLabel: string;
  fromSeq: number;
  toSeq: number;
  kind: 'booked' | 'hold' | 'request';
  expiresAt: Date | null;
  bookingId: number;
  passengerId: number;
  requestId?: number;
  createdBy: number;
};

/**
 * Write one seat leg and its stop steps, under the trip lock. When the unique step key refuses it
 * (an overlapping leg is already there), the leg is taken back out and a BookingError names the seat.
 * Returns the leg's id.
 */
export async function placeLeg(tx: DbOrTx, leg: LegInput): Promise<number> {
  const steps = legSteps(leg.fromSeq, leg.toSeq);
  if (steps.length === 0) fail('seats', `${leg.seatLabel} needs a part of the trip to cover.`);
  const [res] = await tx.insert(seatLegs).values({
    tripId: leg.tripId,
    seatId: leg.seatId,
    fromSeq: leg.fromSeq,
    toSeq: leg.toSeq,
    kind: leg.kind,
    expiresAt: leg.expiresAt,
    bookingId: leg.bookingId,
    passengerId: leg.passengerId,
    requestId: leg.requestId ?? null,
    createdBy: leg.createdBy,
  });
  const id = Number(res.insertId);
  try {
    await tx.insert(seatLegSteps).values(steps.map((step) => ({ legId: id, tripId: leg.tripId, seatId: leg.seatId, step })));
  } catch (error) {
    if (duplicateKey(error) === null) throw error;
    // only that statement failed: take the leg back out, so even a caller that carries on leaves nothing behind
    await tx.delete(seatLegs).where(eq(seatLegs.id, id));
    fail('seats', TAKEN(leg.seatLabel));
  }
  return id;
}

/** Remove legs with their steps: all of one booking's, or these. Under the trip lock. */
export async function removeLegs(tx: DbOrTx, by: { bookingId: number } | { legIds: number[] }): Promise<void> {
  const ids =
    'legIds' in by
      ? by.legIds.filter(isId)
      : (await tx.select({ id: seatLegs.id }).from(seatLegs).where(eq(seatLegs.bookingId, by.bookingId))).map((l) => l.id);
  if (ids.length === 0) return;
  await tx.delete(seatLegSteps).where(inArray(seatLegSteps.legId, ids));
  await tx.delete(seatLegs).where(inArray(seatLegs.id, ids));
}

/**
 * Drop the holds and requests on a trip that have run out (with their steps), under the trip lock,
 * before anything is checked or placed: a run-out hold no longer keeps a seat. Their bookings keep
 * their status until sweepExpired marks them. Returns how many legs went.
 */
export async function releaseExpired(tripId: number, now: Date, tx: DbOrTx): Promise<number> {
  const gone = await tx
    .select({ id: seatLegs.id })
    .from(seatLegs)
    .where(and(eq(seatLegs.tripId, tripId), inArray(seatLegs.kind, ['hold', 'request']), isNotNull(seatLegs.expiresAt), lte(seatLegs.expiresAt, now)));
  await removeLegs(tx, { legIds: gone.map((l) => l.id) });
  return gone.length;
}

/** The trip's legs right now, per seat (read after the trip lock and releaseExpired). */
export async function legsBySeat(tripId: number, tx: DbOrTx): Promise<Map<number, Leg[]>> {
  const rows = await tx
    .select({ seatId: seatLegs.seatId, fromSeq: seatLegs.fromSeq, toSeq: seatLegs.toSeq, kind: seatLegs.kind, expiresAt: seatLegs.expiresAt })
    .from(seatLegs)
    .where(eq(seatLegs.tripId, tripId));
  const out = new Map<number, Leg[]>();
  for (const l of rows) out.set(l.seatId, [...(out.get(l.seatId) ?? []), l]);
  return out;
}

export type SeatRow = { id: number; label: string; kind: 'seater' | 'sleeper'; deck: 'lower' | 'upper'; isQuota: boolean };

export async function busSeats(busId: number, tx: DbOrTx): Promise<Map<string, SeatRow>> {
  const rows = await tx
    .select({ id: seats.id, label: seats.label, kind: seats.kind, deck: seats.deck, isQuota: seats.isQuota })
    .from(seats)
    .where(eq(seats.busId, busId));
  return new Map(rows.map((s) => [s.label.toUpperCase(), { ...s, isQuota: Boolean(s.isQuota) }]));
}

/* ---------- prices ---------- */

type Pricer = {
  /** The fare for a class over the booking's part, surcharge of the boarding date included, or null. */
  fare: (cls: SeatClass) => { amountPaise: number; percent: number; ruleId: number | null } | null;
  ruleName: (id: number | null) => string | null;
};

async function pricer(trip: LockedTrip, fromSeq: number, toSeq: number, tx: DbOrTx): Promise<Pricer> {
  const boardDate = boardingDateKey(trip.departAt, stopAt(trip, fromSeq)?.minutesFromStart ?? 0);
  const [fareRows, ruleRows] = await Promise.all([
    tx.select({ fromSeq: fares.fromSeq, toSeq: fares.toSeq, seatClass: fares.seatClass, amountPaise: fares.amountPaise }).from(fares).where(eq(fares.routeId, trip.routeId)),
    tx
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
  ]);
  const rules: Surcharge[] = ruleRows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
  const names = new Map(ruleRows.map((r) => [r.id, r.name]));
  const cache = new Map<SeatClass, ReturnType<Pricer['fare']>>();
  return {
    fare: (cls) => {
      if (!cache.has(cls)) {
        cache.set(cls, partFare({ rows: fareRows as FareRow[], stops: trip.stops, from: fromSeq, to: toSeq, cls, rules, departAt: trip.departAt, routeId: trip.routeId, busId: trip.busId }));
      }
      return cache.get(cls)!;
    },
    ruleName: (id) => (id === null ? null : (names.get(id) ?? null)),
  };
}

const CLASS_WORDS: Record<SeatClass, string> = { seater: 'seater', sleeper_lower: 'lower berth', sleeper_upper: 'upper berth' };
const NO_FARE = (trip: LockedTrip, cls: SeatClass, from: number, to: number) =>
  `There is no ${CLASS_WORDS[cls]} fare from ${partWords(trip, from, to)}. Add one on the Fares page first.`;

/* ---------- a passenger's seats cover their part ---------- */

type Run = { from: number; to: number };

/** What is wrong with one passenger's seats against the part: a gap, two seats on one stretch, or null. */
function coverProblem(trip: LockedTrip, name: string, part: Run, runs: Run[]): string | null {
  let at = part.from;
  for (const r of [...runs].sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (r.from > at) return `${name} has no seat from ${partWords(trip, at, r.from)}. Pick a seat for that part too.`;
    if (r.from < at) return `${name} has two seats from ${partWords(trip, r.from, Math.min(at, r.to))}. Give each seat its own part of the way.`;
    at = r.to;
  }
  if (at < part.to) return `${name} has no seat from ${partWords(trip, at, part.to)}. Pick a seat for that part too.`;
  return null;
}

/* ---------- holding seats ---------- */

export type HoldInput = {
  tripId: number;
  fromSeq: number;
  toSeq: number;
  passengers: { name: string; age: number | string; gender: string }[];
  /**
   * `passenger` is an index into `passengers`. A seat without its own fromSeq/toSeq covers the whole
   * part. One passenger on two seats that together cover the part exactly (split seats): only the
   * trip's own conductor.
   */
  seats: {
    label: string;
    passenger: number;
    fromSeq?: number;
    toSeq?: number;
    /** The free run the desk showed for a partly free seat that staff chose to send to the conductor. */
    partly?: { fromSeq: number; toSeq: number };
  }[];
  phone: string;
  email?: string | null;
  agentId?: number | null;
  enquiryId?: number | null;
  /** "Payment received": confirm in the same transaction, with the UPI reference when there is one. */
  paid?: { utr?: string | null } | null;
};

export type HoldResult = {
  bookingId: number;
  code: string;
  status: 'held' | 'confirmed';
  holdExpiresAt: Date | null;
  /** Partly free seats sent to the conductor: the run each is free for. */
  requests: { label: string; freeFromCity: string; freeToCity: string }[];
};

type ReadHold = {
  tripId: number;
  fromSeq: number;
  toSeq: number;
  people: Passenger[];
  picks: { label: string; passenger: number; fromSeq: number | null; toSeq: number | null; partly: Run | null }[];
  phone: string;
  email: string | null;
  agentId: number | null;
  enquiryId: number | null;
  paid: boolean;
  utr: string | null;
};

/** Everything that can be checked before the database: all at once, so the form shows every problem. */
function readHold(input: HoldInput): ReadHold {
  const f = (input !== null && typeof input === 'object' ? input : {}) as Partial<HoldInput>;
  const errors: Record<string, string> = {};

  const fromSeq = whole(f.fromSeq);
  const toSeq = whole(f.toSeq);
  if (fromSeq === null || toSeq === null) errors.form = 'Pick where they board and where they get off.';
  else if (fromSeq >= toSeq) errors.form = 'The boarding stop has to come before the drop stop.';

  const people: Passenger[] = [];
  const rawPeople = Array.isArray(f.passengers) ? f.passengers : [];
  if (rawPeople.length === 0) errors.passengers = 'Add a passenger for each seat.';
  else if (rawPeople.length > STAFF_MAX_SEATS) errors.passengers = `One booking can have at most ${STAFF_MAX_SEATS} passengers.`;
  else {
    rawPeople.forEach((p, i) => {
      const r = checkPassenger(p);
      if (r.ok) people.push(r.value);
      else for (const [k, msg] of Object.entries(r.errors)) errors[`passenger.${i}.${k}`] = msg;
    });
  }

  const picks: ReadHold['picks'] = [];
  const rawSeats = Array.isArray(f.seats) ? f.seats : [];
  if (rawSeats.length === 0) errors.seats = 'Pick at least one seat on the map.';
  else if (rawSeats.length > STAFF_MAX_SEATS) errors.seats = `One booking can have at most ${STAFF_MAX_SEATS} seats.`;
  else {
    for (const s of rawSeats) {
      const o = (s !== null && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      const label = typeof o.label === 'string' ? o.label.trim().toUpperCase().slice(0, 16) : '';
      const passenger = whole(o.passenger);
      const hasRun = o.fromSeq !== undefined || o.toSeq !== undefined;
      const sFrom = hasRun ? whole(o.fromSeq) : null;
      const sTo = hasRun ? whole(o.toSeq) : null;
      if (!label) {
        errors.seats = 'Pick at least one seat on the map.';
        break;
      }
      // one seat twice only for two runs of its own that do not overlap (the conductor's second seat
      // for a rest of the way in two pieces, before and after the free run)
      const clash = picks
        .filter((p) => p.label === label)
        .some((t) => !hasRun || t.fromSeq === null || t.toSeq === null || sFrom === null || sTo === null || (t.fromSeq < sTo && sFrom < t.toSeq));
      if (clash) {
        errors.seats = `${label} is in the list twice.`;
        break;
      }
      if (passenger === null || passenger < 0 || passenger >= rawPeople.length) {
        errors.seats = `Choose who sits in ${label}.`;
        break;
      }
      if (hasRun && (sFrom === null || sTo === null || sFrom >= sTo)) {
        errors.seats = `Pick where ${label} starts and ends.`;
        break;
      }
      let partly: Run | null = null;
      if (o.partly !== undefined && o.partly !== null) {
        const q = (typeof o.partly === 'object' ? o.partly : {}) as Record<string, unknown>;
        const pFrom = whole(q.fromSeq);
        const pTo = whole(q.toSeq);
        if (pFrom === null || pTo === null || pFrom >= pTo) {
          errors.seats = `${label} changed while you were picking. Pick again.`;
          break;
        }
        partly = { from: pFrom, to: pTo };
      }
      picks.push({ label, passenger, fromSeq: sFrom, toSeq: sTo, partly });
    }
    if (!errors.seats && rawPeople.length <= STAFF_MAX_SEATS) {
      const seatless = rawPeople.findIndex((_, i) => !picks.some((p) => p.passenger === i));
      if (seatless >= 0) errors.seats = `Pick a seat for ${people[seatless]?.name ?? `passenger ${seatless + 1}`}.`;
    }
  }

  const phone = normalizePhone(typeof f.phone === 'string' ? f.phone.slice(0, 40) : '');
  if (!phone) errors.phone = BAD_PHONE;
  const email = typeof f.email === 'string' ? normalizeEmail(f.email.slice(0, 191)) : '';
  if (email && !isEmail(email)) errors.email = BAD_EMAIL;

  const given = (v: unknown) => v !== null && v !== undefined;
  const agentId = given(f.agentId) ? whole(f.agentId) : null;
  if (given(f.agentId) && !isId(agentId)) errors.agentId = 'Pick an agent from the list, or leave it empty.';
  const enquiryId = given(f.enquiryId) ? whole(f.enquiryId) : null;
  if (given(f.enquiryId) && !isId(enquiryId)) errors.enquiryId = 'We could not find that enquiry.';

  const paid = f.paid !== null && f.paid !== undefined && typeof f.paid === 'object';
  let utr: string | null = null;
  if (paid) {
    const u = cleanUtr((f.paid as { utr?: unknown }).utr);
    if (u.ok) utr = u.utr;
    else errors.utr = u.error;
  }

  if (Object.keys(errors).length) throw new BookingError(errors);
  return { tripId: whole(f.tripId) ?? 0, fromSeq: fromSeq!, toSeq: toSeq!, people, picks, phone: phone!, email: email || null, agentId, enquiryId, paid, utr };
}

/** A UPI reference already on another booking: refused with that booking's code. */
async function refuseUsedUtr(utr: string | null, ownId: number | null, tx: DbOrTx): Promise<void> {
  if (!utr) return;
  const [other] = await tx.select({ id: bookings.id, code: bookings.code }).from(bookings).where(eq(bookings.utr, utr)).limit(1);
  if (other && other.id !== ownId) fail('utr', UTR_USED(other.code));
}

/** A duplicate UTR that got past the check (two confirms at once): the same message, read after the rollback. */
async function utrDuplicate(error: unknown, utr: string | null, database: DbOrTx): Promise<never> {
  const dup = duplicateKey(error);
  if (dup !== null && utr && dup.includes('bookings_utr_unique')) {
    const [other] = await database.select({ code: bookings.code }).from(bookings).where(eq(bookings.utr, utr)).limit(1);
    fail('utr', UTR_USED(other?.code ?? 'another booking'));
  }
  throw error;
}

/** A new booking row, retrying the rare clash of a random code. Returns its id, code and ticket token. */
async function insertBooking(values: Omit<typeof bookings.$inferInsert, 'code' | 'ticketToken'>, tx: DbOrTx): Promise<{ id: number; code: string; ticketToken: string }> {
  for (let attempt = 0; ; attempt++) {
    const code = newBookingCode();
    const ticketToken = randomBytes(16).toString('base64url');
    try {
      const [res] = await tx.insert(bookings).values({ ...values, code, ticketToken });
      return { id: Number(res.insertId), code, ticketToken };
    } catch (error) {
      const dup = duplicateKey(error);
      const clash = dup !== null && (dup.includes('bookings_code_unique') || dup.includes('bookings_ticket_token_unique'));
      if (!clash || attempt >= 4) throw error;
    }
  }
}

async function runConfirmedHooks(bookingId: number, tx: DbOrTx): Promise<void> {
  for (const hook of onConfirmed) await hook(bookingId, tx);
}

/**
 * Hold seats on one trip for one part of its route, for staff: admin and the ticket team until the
 * bus leaves the boarding stop, the trip's own conductor until it reaches the drop stop. Prices are
 * worked out here (partFare, the boarding date's surcharge), never taken from the client. A partly
 * free seat picked by admin or the team becomes a request to the conductor, with a request leg on its
 * free run; the trip's conductor is asked for a second seat instead. With `paid`, the booking is
 * confirmed in the same transaction (refused while a request waits). Throws BookingError for anything
 * staff can fix; nothing is written then.
 */
export async function holdSeats(input: HoldInput, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<HoldResult> {
  const h = readHold(input);
  // the enquiry's customer, read before any lock: their users row is locked with the other people,
  // before the trip, and the enquiry is read again under its own lock below
  let peekCustomer: number | null = null;
  if (h.enquiryId !== null) {
    const [e] = await database.select({ customerId: enquiries.customerId }).from(enquiries).where(eq(enquiries.id, h.enquiryId)).limit(1);
    if (!e) fail('enquiryId', 'That enquiry is no longer open for this trip.');
    peekCustomer = e.customerId;
  }
  try {
    return await seatTransaction(database, async (tx) => {
      const rules = await getSettings(tx);
      const { holdMinutes } = rules;
      const trip = await lockTripForSeats(h.tripId, tx, [actor?.id, h.agentId, peekCustomer]);
      const role = sellerRole(actor, trip);
      if (!stopAt(trip, h.fromSeq) || !stopAt(trip, h.toSeq)) fail('form', 'Those stops are not on this trip’s route.');
      checkSellable(trip, role, h.fromSeq, h.toSeq, now, rules.saleCutoffMinutes);
      // the admin's limit (10 at most, already checked before the database)
      if (h.picks.length > rules.staffMaxSeats || h.people.length > rules.staffMaxSeats) {
        fail('seats', `One booking can have at most ${rules.staffMaxSeats} ${rules.staffMaxSeats === 1 ? 'seat' : 'seats'}.`);
      }
      const ownConductor = role === 'conductor';

      if (h.agentId !== null) {
        const [agent] = await tx.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, h.agentId)).limit(1);
        if (!agent || agent.role !== 'agent' || agent.status !== 'active') fail('agentId', 'Pick an active agent from the list, or leave it empty.');
      }
      // the enquiry after the trip, in the lock order
      let customerId: number | null = null;
      let enquiryClaimer: number | null = null;
      if (h.enquiryId !== null) {
        const [e] = await tx
          .select({ tripId: enquiries.tripId, status: enquiries.status, customerId: enquiries.customerId, claimedBy: enquiries.claimedBy })
          .from(enquiries)
          .where(eq(enquiries.id, h.enquiryId))
          .for('update');
        // an enquiry's customer never changes; were it to, their row would not be locked
        if (!e || e.tripId !== trip.id || !OPEN_ENQUIRY.includes(e.status) || e.customerId !== peekCustomer) fail('enquiryId', 'That enquiry is no longer open for this trip.');
        // seats are held once per enquiry: a hold let go or run out puts it back to "picked up"
        if (e.status !== 'sent' && e.status !== 'claimed') fail('enquiryId', 'Seats are already held for this enquiry. Open its booking instead.');
        // whoever picked it up holds its seats (admin may step in); an agent never holds, so the trip's
        // conductor holds for the agent's enquiry ("Agent asks")
        const forAgentByConductor = ownConductor && e.claimedBy !== null && e.claimedBy === h.agentId;
        if (e.claimedBy !== null && e.claimedBy !== actor.id && actor.role !== 'admin' && !forAgentByConductor) fail('enquiryId', 'Someone else picked up this enquiry.');
        customerId = e.customerId;
        enquiryClaimer = e.claimedBy;
      }

      await releaseExpired(trip.id, now, tx);
      const [bySeat, legs, price] = await Promise.all([busSeats(trip.busId, tx), legsBySeat(trip.id, tx), pricer(trip, h.fromSeq, h.toSeq, tx)]);
      const part = { from: h.fromSeq, to: h.toSeq };

      // each pick checked against the seats as they are now
      type Planned = {
        label: string;
        seat: SeatRow;
        cls: SeatClass;
        passenger: number;
        run: Run;
        extra: boolean;
        farePaise: number;
        /** Partly free, picked by admin or the team and sent to the conductor: the free run the request leg sits on. */
        request: Run | null;
      };
      const planned: Planned[] = [];
      let applied: { percent: number; ruleId: number | null } | null = null;
      for (let i = 0; i < h.people.length; i++) {
        const mine = h.picks.filter((p) => p.passenger === i);
        if (mine.length > 1 && !ownConductor) fail('seats', 'Only the trip’s conductor can put one passenger on two seats.');
        const seatCount = new Set(mine.map((p) => p.label)).size;
        if (seatCount > 1 + MAX_EXTRA_SEATS) fail('seats', `${h.people[i].name} has ${seatCount} seats. One passenger can have at most ${MAX_EXTRA_SEATS + 1}.`);
        const runs = mine.map((p) => ({ from: p.fromSeq ?? part.from, to: p.toSeq ?? part.to }));
        for (const [k, r] of runs.entries()) {
          if (r.from < part.from || r.to > part.to) fail('seats', `${mine[k].label} has to be within ${partWords(trip, part.from, part.to)}.`);
        }
        const problem = coverProblem(trip, h.people[i].name, part, runs);
        if (problem) fail('seats', problem);

        const theirs: Planned[] = [];
        mine.forEach((p, k) => {
          const seat = bySeat.get(p.label);
          if (!seat) fail('seats', `${p.label} is not a seat on this bus.`);
          const run = runs[k];
          if (seat.isQuota && !ownConductor) fail('seats', QUOTA(seat.label));
          const st = seatState(legs.get(seat.id) ?? [], run, now);
          let request: Run | null = null;
          if (st.state === 'booked' || st.state === 'held') fail('seats', TAKEN(seat.label));
          if (st.state === 'partly') {
            const free = { from: st.freeFrom!, to: st.freeTo! };
            const free2 = partWords(trip, free.from, free.to);
            if (ownConductor) {
              const rest = remainderOf(run, free).map((r) => partWords(trip, r.from, r.to)).join(' and ');
              // the desk showed it free (it offers the split itself): someone else just took a piece of it
              fail('seats', `${seat.label} was just taken for part of that trip. It is free from ${free2} only: add a second seat for ${rest}, or pick another seat.`);
            }
            // only a seat the desk showed as partly free, and sent to the conductor with that very run,
            // becomes a request; one that changed under the desk is refused, so staff look again
            if (!p.partly) fail('seats', TAKEN(seat.label));
            if (p.partly.from !== free.from || p.partly.to !== free.to) fail('seats', `${seat.label} changed while you were picking. Pick again.`);
            if (h.paid) fail('seats', `${seat.label} is free from ${free2} only, so the conductor decides first. Hold the seats now and take the payment once they agree.`);
            request = free;
          }
          // a seat sent as partly free that is free for its whole run now is simply held
          theirs.push({ label: seat.label, seat, cls: seatClassOf(seat), passenger: i, run: request ?? run, extra: true, farePaise: 0, request });
        });

        // the passenger's fare rides on their dearest seat for the part (whatever order the seats came
        // in); any other seat of theirs is an extra at ₹0
        const priced = theirs.map((t) => ({ t, f: price.fare(t.cls) }));
        const best = priced
          .filter((x) => x.f !== null)
          .sort((a, b) => b.f!.amountPaise - a.f!.amountPaise || a.t.run.from - b.t.run.from || a.t.label.localeCompare(b.t.label))[0];
        if (!best) fail('seats', NO_FARE(trip, theirs[0].cls, part.from, part.to));
        best.t.extra = false;
        best.t.farePaise = best.f!.amountPaise;
        applied ??= { percent: best.f!.percent, ruleId: best.f!.ruleId };
        planned.push(...theirs);
      }

      // the order the seats were picked in (one seat twice: by its run)
      planned.sort((a, b) => h.picks.findIndex((p) => p.label === a.label) - h.picks.findIndex((p) => p.label === b.label) || a.run.from - b.run.from);
      const requests = planned.filter((p) => p.request);
      const totalPaise = planned.reduce((sum, p) => sum + p.farePaise, 0);
      const status: 'held' | 'confirmed' = h.paid ? 'confirmed' : 'held';
      const holdExpiresAt = h.paid ? null : holdEndsAt(now, holdMinutes);
      const a = applied as { percent: number; ruleId: number | null } | null;
      await refuseUsedUtr(h.utr, null, tx);

      // booking → its passengers and items → seat requests → legs
      const booking = await insertBooking(
        {
          tripId: trip.id,
          fromSeq: part.from,
          toSeq: part.to,
          status,
          channel: role,
          bookedBy: actor.id,
          agentId: h.agentId,
          customerId,
          enquiryId: h.enquiryId,
          contactPhone: h.phone,
          email: h.email,
          totalPaise,
          surchargePercent: a?.percent ?? 0,
          surchargeRuleId: a?.ruleId ?? null,
          surchargeName: price.ruleName(a?.ruleId ?? null),
          holdExpiresAt,
          confirmedAt: h.paid ? now : null,
          confirmedBy: h.paid ? actor.id : null,
          utr: h.utr,
          createdAt: now,
        },
        tx,
      );
      const passengerIds: number[] = [];
      for (const [i, p] of h.people.entries()) {
        const [res] = await tx.insert(bookingPassengers).values({ bookingId: booking.id, name: p.name, age: p.age, gender: p.gender, sort: i });
        passengerIds.push(Number(res.insertId));
      }
      for (const p of planned) {
        await tx.insert(bookingItems).values({
          bookingId: booking.id,
          passengerId: passengerIds[p.passenger],
          seatId: p.seat.id,
          seatLabel: p.label,
          seatClass: p.cls,
          fromSeq: p.run.from,
          toSeq: p.run.to,
          farePaise: p.farePaise,
          isQuota: p.seat.isQuota,
          isExtra: p.extra,
        });
      }
      // keyed by the planned row: one seat may be in the list twice (the conductor's two-piece rest)
      const requestIds = new Map<Planned, number>();
      for (const p of requests) {
        const [res] = await tx.insert(seatRequests).values({
          tripId: trip.id,
          seatId: p.seat.id,
          bookingId: booking.id,
          passengerId: passengerIds[p.passenger],
          askFrom: part.from,
          askTo: part.to,
          freeFrom: p.request!.from,
          freeTo: p.request!.to,
          status: 'pending',
          askedBy: actor.id,
          escalatesAt: escalatesAt(now, atStop(trip, part.from), {
            minutes: rules.requestEscalateMinutes,
            urgentMinutes: rules.requestEscalateUrgentMinutes,
            urgentHours: rules.requestUrgentHours,
          }),
          createdAt: now,
        });
        requestIds.set(p, Number(res.insertId));
      }
      for (const p of planned) {
        await placeLeg(tx, {
          tripId: trip.id,
          seatId: p.seat.id,
          seatLabel: p.label,
          fromSeq: p.run.from,
          toSeq: p.run.to,
          kind: p.request ? 'request' : h.paid ? 'booked' : 'hold',
          expiresAt: h.paid ? null : holdExpiresAt,
          bookingId: booking.id,
          passengerId: passengerIds[p.passenger],
          requestId: requestIds.get(p),
          createdBy: actor.id,
        });
      }

      await tx.insert(bookingEvents).values({
        bookingId: booking.id,
        kind: status,
        text: requests.length ? `${requests.map((r) => r.label).join(', ')} sent to the conductor` : null,
        byUser: actor.id,
        createdAt: now,
      });
      // the customer's enquiry moves on: seats held (and, paid at once, ticketed by the onConfirmed hook)
      if (h.enquiryId !== null) {
        await tx
          .update(enquiries)
          .set({ status: 'seats_held', claimedBy: enquiryClaimer ?? actor.id })
          .where(eq(enquiries.id, h.enquiryId));
        await tx.insert(enquiryEvents).values({
          enquiryId: h.enquiryId,
          kind: 'seats_held',
          text: `${booking.code}: ${[...new Set(planned.map((p) => p.label))].join(', ')}${holdExpiresAt ? ` until ${formatIstTime(holdExpiresAt)}` : ''}`,
          byUser: actor.id,
          createdAt: now,
        });
        // and the customer's chat says so (paid at once, the ticket line comes from the payment hook)
        if (holdExpiresAt) await systemLine(h.enquiryId, `Seats held until ${formatIstTime(holdExpiresAt)}`, tx);
      }
      await logActivity(
        actor.id,
        h.paid ? 'book_seats' : 'hold_seats',
        'booking',
        booking.id,
        {
          code: booking.code,
          tripId: trip.id,
          busCode: trip.busCode,
          fromSeq: part.from,
          toSeq: part.to,
          seats: planned.map((p) => p.label),
          seatCount: planned.length,
          totalPaise,
          channel: role,
          requests: requests.map((r) => r.label),
          ...(h.enquiryId !== null ? { enquiryId: h.enquiryId } : {}),
        },
        tx,
      );
      if (h.paid) await runConfirmedHooks(booking.id, tx);

      return {
        bookingId: booking.id,
        code: booking.code,
        status,
        holdExpiresAt,
        requests: requests.map((r) => ({ label: r.label, freeFromCity: cityAt(trip, r.request!.from), freeToCity: cityAt(trip, r.request!.to) })),
      };
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    return utrDuplicate(error, h.utr, database);
  }
}

/* ---------- one booking, locked ---------- */

/** The booking's trip, read without a lock: which trip to lock first. */
async function tripOfBooking(bookingId: number, database: DbOrTx): Promise<number> {
  if (!isId(bookingId)) fail('form', NO_BOOKING);
  const [b] = await database.select({ tripId: bookings.tripId }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!b) fail('form', NO_BOOKING);
  return b!.tripId;
}

/** The booking row, locked after its trip. */
export async function lockBooking(bookingId: number, tripId: number, tx: DbOrTx) {
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('update');
  if (!b || b.tripId !== tripId) fail('form', NO_BOOKING);
  return b!;
}

const STATUS_REFUSAL: Partial<Record<BookingStatus, string>> = {
  confirmed: 'This booking is already confirmed.',
  released: 'This hold was let go. Hold the seats again.',
  cancelled: 'This booking is cancelled.',
};

/**
 * "Payment received": confirm a held booking, with the UPI reference when there is one (12 digits,
 * used once). A hold that ran out is confirmed too when its seats are still free: its legs are placed
 * again as booked; when someone took one meanwhile, refused naming it. Refused while a seat request
 * waits for the conductor. `upiId` is the UPI ID paid into, kept from step 7 (taken, not stored yet).
 */
export async function confirmBooking(
  bookingId: number,
  payment: { utr?: string | null; upiId?: number | null },
  actor: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ code: string; ticketToken: string }> {
  const u = cleanUtr(payment?.utr);
  if (!u.ok) fail('utr', u.error);
  const utr = u.ok ? u.utr : null;
  const tripId = await tripOfBooking(bookingId, database);
  try {
    return await seatTransaction(database, async (tx) => {
      const rules = await getSettings(tx);
      const trip = await lockTripForSeats(tripId, tx, [actor?.id]);
      // who may act comes first: someone who may not learns nothing about the booking
      const role = sellerRole(actor, trip);
      const b = await lockBooking(bookingId, trip.id, tx);
      const refusal = STATUS_REFUSAL[b.status];
      if (refusal) fail('form', refusal);
      const ranOut = b.status === 'expired' || !b.holdExpiresAt || b.holdExpiresAt.getTime() <= now.getTime();
      // a live hold is paid for until boarding; a hold that ran out is sold afresh, so the cutoff applies
      checkSellable(trip, role, b.fromSeq, b.toSeq, now, ranOut ? rules.saleCutoffMinutes : 0);

      const reqs = await tx.select({ seatId: seatRequests.seatId, status: seatRequests.status }).from(seatRequests).where(eq(seatRequests.bookingId, b.id));
      const [items, people] = await Promise.all([
        tx.select().from(bookingItems).where(eq(bookingItems.bookingId, b.id)).orderBy(asc(bookingItems.id)),
        tx.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, b.id)).orderBy(asc(bookingPassengers.sort)),
      ]);
      const labelOf = (seatId: number) => items.find((i) => i.seatId === seatId)?.seatLabel ?? 'A seat';
      // a request still pending on a hold that ran out has lapsed in all but name (the sweep makes it so)
      const lapsed = reqs.find((r) => r.status === 'lapsed' || (r.status === 'pending' && ranOut));
      if (lapsed) fail('form', `The hold ran out before the conductor decided on ${labelOf(lapsed.seatId)}. Hold the seats again.`);
      const waiting = reqs.find((r) => r.status === 'pending');
      if (waiting) fail('form', `${labelOf(waiting.seatId)} is waiting for the conductor. Take the payment once they decide.`);
      if (items.length === 0) fail('form', 'This booking has no seats. Add a seat first.');
      // a quota seat whose hold ran out is sold afresh: only the trip's conductor may (as when holding it)
      if (ranOut && role !== 'conductor') {
        const quotaNow = new Set(
          (await tx.select({ id: seats.id }).from(seats).where(and(inArray(seats.id, items.map((i) => i.seatId)), eq(seats.isQuota, true)))).map((q) => q.id),
        );
        const quota = items.find((i) => i.isQuota || quotaNow.has(i.seatId));
        if (quota) fail('seats', QUOTA(quota.seatLabel));
      }
      for (const p of people) {
        const runs = items.filter((i) => i.passengerId === p.id).map((i) => ({ from: i.fromSeq, to: i.toSeq }));
        const problem = runs.length ? coverProblem(trip, p.name, { from: b.fromSeq, to: b.toSeq }, runs) : `${p.name} has no seat. Add one first.`;
        if (problem) fail('seats', problem);
      }
      await refuseUsedUtr(utr, b.id, tx);

      // the legs again, as booked: a run-out hold's seats may have gone to someone else meanwhile
      await releaseExpired(trip.id, now, tx);
      await removeLegs(tx, { bookingId: b.id });
      const legs = await legsBySeat(trip.id, tx);
      for (const item of items) {
        const st = seatState(legs.get(item.seatId) ?? [], { from: item.fromSeq, to: item.toSeq }, now);
        if (st.state !== 'free') fail('seats', `${item.seatLabel} was taken by someone else after this hold ran out. Pick another seat and hold it again.`);
      }
      for (const item of items) {
        await placeLeg(tx, {
          tripId: trip.id,
          seatId: item.seatId,
          seatLabel: item.seatLabel,
          fromSeq: item.fromSeq,
          toSeq: item.toSeq,
          kind: 'booked',
          expiresAt: null,
          bookingId: b.id,
          passengerId: item.passengerId,
          createdBy: actor.id,
        });
      }

      // step 7: the latest pay request is paid, and the UPI ID it named is where the money went
      const settledUpi = await settlePayRequest(b.id, tx);
      const paidUpiId = payment?.upiId ?? settledUpi;
      await tx.update(bookings).set({ status: 'confirmed', confirmedAt: now, confirmedBy: actor.id, utr, holdExpiresAt: null, paidUpiId }).where(eq(bookings.id, b.id));
      await tx.insert(bookingEvents).values({ bookingId: b.id, kind: 'confirmed', text: utr ? `UPI reference ${utr}` : null, byUser: actor.id, createdAt: now });
      await logActivity(
        actor.id,
        'confirm_booking',
        'booking',
        b.id,
        { code: b.code, tripId: trip.id, busCode: trip.busCode, seatCount: items.length, totalPaise: b.totalPaise, withUtr: Boolean(utr), wasExpired: b.status === 'expired' },
        tx,
      );
      await runConfirmedHooks(b.id, tx);
      return { code: b.code, ticketToken: b.ticketToken };
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    return utrDuplicate(error, utr, database);
  }
}

/** Lapse a booking's pending seat requests. Returns how many. */
export async function lapseRequests(bookingId: number, now: Date, tx: DbOrTx, reason: string): Promise<number> {
  const pending = await tx
    .select({ id: seatRequests.id })
    .from(seatRequests)
    .where(and(eq(seatRequests.bookingId, bookingId), eq(seatRequests.status, 'pending')));
  if (pending.length === 0) return 0;
  await tx
    .update(seatRequests)
    .set({ status: 'lapsed', decidedAt: now, reason })
    .where(inArray(seatRequests.id, pending.map((r) => r.id)));
  return pending.length;
}

/** "Let the hold go": a held booking is released, its legs removed and its requests lapsed. */
export async function releaseHold(bookingId: number, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  const tripId = await tripOfBooking(bookingId, database);
  await seatTransaction(database, async (tx) => {
    const trip = await lockTripForSeats(tripId, tx, [actor?.id]);
    // who may act comes first: someone who may not learns nothing about the booking
    sellerRole(actor, trip);
    const b = await lockBooking(bookingId, trip.id, tx);
    if (b.status === 'expired') fail('form', 'This hold has already run out.');
    const refusal = STATUS_REFUSAL[b.status];
    if (refusal) fail('form', refusal);
    const lapsed = await lapseRequests(b.id, now, tx, 'The hold was let go');
    await removeLegs(tx, { bookingId: b.id });
    await tx.update(bookings).set({ status: 'released' }).where(eq(bookings.id, b.id));
    await tx.insert(bookingEvents).values({ bookingId: b.id, kind: 'released', byUser: actor.id, createdAt: now });
    await enquiryBackToClaimed(b.enquiryId, 'hold_released', 'The seats were let go', actor.id, now, tx);
    await logActivity(actor.id, 'release_hold', 'booking', b.id, { code: b.code, tripId: trip.id, busCode: trip.busCode, lapsedRequests: lapsed }, tx);
  });
}

/**
 * Add a seat to a live hold for one of its passengers, for a run of stops within the booking's part
 * that none of their seats covers yet. Their first seat carries their fare; one added to a passenger
 * who already has a seat is an extra at ₹0, and one for a passenger with none (their seat was
 * declined) carries their fare. The seat has to be free for that run; it is held until the booking's
 * hold runs out.
 */
export async function addSeatToHold(
  bookingId: number,
  passengerId: number,
  seat: { label: string; fromSeq: number; toSeq: number },
  actor: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<void> {
  const label = typeof seat?.label === 'string' ? seat.label.trim().toUpperCase().slice(0, 16) : '';
  const run = { from: whole(seat?.fromSeq), to: whole(seat?.toSeq) };
  if (!label) fail('seats', 'Pick a seat on the map.');
  if (run.from === null || run.to === null || run.from >= run.to) fail('seats', `Pick where ${label} starts and ends.`);
  const tripId = await tripOfBooking(bookingId, database);
  await seatTransaction(database, async (tx) => {
    const rules = await getSettings(tx);
    const trip = await lockTripForSeats(tripId, tx, [actor?.id]);
    // who may act comes first: someone who may not learns nothing about the booking
    const role = sellerRole(actor, trip);
    const b = await lockBooking(bookingId, trip.id, tx);
    if (b.status !== 'held' || !b.holdExpiresAt || b.holdExpiresAt.getTime() <= now.getTime()) {
      fail('form', STATUS_REFUSAL[b.status] ?? 'This hold has run out. Hold the seats again.');
    }
    // an added seat is a new sale: the cutoff applies
    checkSellable(trip, role, b.fromSeq, b.toSeq, now, rules.saleCutoffMinutes);
    const r = run as Run;
    if (r.from < b.fromSeq || r.to > b.toSeq) fail('seats', `${label} has to be within ${partWords(trip, b.fromSeq, b.toSeq)}.`);

    const [items, [person]] = await Promise.all([
      tx.select().from(bookingItems).where(eq(bookingItems.bookingId, b.id)),
      tx.select().from(bookingPassengers).where(and(eq(bookingPassengers.id, passengerId), eq(bookingPassengers.bookingId, b.id))).limit(1),
    ]);
    if (!person) fail('form', 'That passenger is not on this booking.');
    if (items.length >= rules.staffMaxSeats) fail('seats', `One booking can have at most ${rules.staffMaxSeats} ${rules.staffMaxSeats === 1 ? 'seat' : 'seats'}.`);
    const theirs = items.filter((i) => i.passengerId === person!.id);
    if (theirs.filter((i) => i.isExtra).length >= MAX_EXTRA_SEATS) {
      fail('seats', `${person!.name} already has ${MAX_EXTRA_SEATS} extra seats. One passenger can have at most ${MAX_EXTRA_SEATS + 1} seats.`);
    }
    const clash = theirs.find((i) => i.fromSeq < r.to && r.from < i.toSeq);
    if (clash) fail('seats', `${person!.name} already has ${clash.seatLabel} from ${partWords(trip, Math.max(clash.fromSeq, r.from), Math.min(clash.toSeq, r.to))}.`);

    await releaseExpired(trip.id, now, tx);
    const [bySeat, legs, price] = await Promise.all([busSeats(trip.busId, tx), legsBySeat(trip.id, tx), pricer(trip, b.fromSeq, b.toSeq, tx)]);
    const s = bySeat.get(label);
    if (!s) fail('seats', `${label} is not a seat on this bus.`);
    if (s!.isQuota && role !== 'conductor') fail('seats', QUOTA(s!.label));
    const st = seatState(legs.get(s!.id) ?? [], r, now);
    if (st.state !== 'free') fail('seats', st.state === 'partly' ? `${s!.label} is free for only part of that. Pick a seat free from ${partWords(trip, r.from, r.to)}.` : TAKEN(s!.label));

    // the passenger's fare rides on their dearest seat (as when holding): a dearer seat added takes
    // the fare over, and the seat that had it becomes the ₹0 extra
    const cls = seatClassOf(s!);
    const carrier = theirs.find((i) => !i.isExtra) ?? null;
    const f = price.fare(cls);
    let extra = carrier !== null;
    let farePaise = 0;
    if (carrier === null) {
      if (!f) fail('seats', NO_FARE(trip, cls, b.fromSeq, b.toSeq));
      farePaise = f!.amountPaise;
    } else if (f && f.amountPaise > carrier.farePaise) {
      extra = false;
      farePaise = f.amountPaise;
      await tx.update(bookingItems).set({ isExtra: true, farePaise: 0 }).where(eq(bookingItems.id, carrier.id));
    }
    const added = farePaise - (carrier !== null && !extra ? carrier.farePaise : 0);
    await tx.insert(bookingItems).values({
      bookingId: b.id,
      passengerId: person!.id,
      seatId: s!.id,
      seatLabel: s!.label,
      seatClass: cls,
      fromSeq: r.from,
      toSeq: r.to,
      farePaise,
      isQuota: s!.isQuota,
      isExtra: extra,
    });
    await placeLeg(tx, {
      tripId: trip.id,
      seatId: s!.id,
      seatLabel: s!.label,
      fromSeq: r.from,
      toSeq: r.to,
      kind: 'hold',
      expiresAt: b.holdExpiresAt,
      bookingId: b.id,
      passengerId: person!.id,
      createdBy: actor.id,
    });
    if (added) await tx.update(bookings).set({ totalPaise: b.totalPaise + added }).where(eq(bookings.id, b.id));
    await tx.insert(bookingEvents).values({ bookingId: b.id, kind: 'seat_added', text: `${s!.label} from ${partWords(trip, r.from, r.to)}`, byUser: actor.id, createdAt: now });
    await logActivity(actor.id, 'add_seat', 'booking', b.id, { code: b.code, tripId: trip.id, seat: s!.label, fromSeq: r.from, toSeq: r.to, farePaise, extra }, tx);
  });
}

/* ---------- making run-out holds permanent ---------- */

/**
 * Holds past their time become `expired` for good: their legs and steps go, their pending requests
 * lapse, each gets an `expired` event and a log line (by Bus Radio, no user). Reads already treat a
 * run-out hold as gone; this tidies up. One short transaction per trip, oldest first, at most `limit`
 * bookings a run. Runs at the top of the staff desk, list and queue pages and from /api/cron/sweep.
 * `enquiries` counts enquiries moved back (step 5 task 5); 0 until then. `only.tripId` sweeps that trip
 * alone (a desk tidies its own trip first).
 */
export async function sweepExpired(
  now: Date,
  database: DbOrTx = appDb,
  limit = 100,
  only: { tripId?: number } = {},
): Promise<{ holds: number; requests: number; enquiries: number }> {
  const out = { holds: 0, requests: 0, enquiries: 0 };
  const tripId = only?.tripId;
  const due = await database
    .select({ id: bookings.id, tripId: bookings.tripId })
    .from(bookings)
    .where(and(eq(bookings.status, 'held'), lte(bookings.holdExpiresAt, now), isId(tripId) ? eq(bookings.tripId, tripId) : undefined))
    .orderBy(asc(bookings.holdExpiresAt), asc(bookings.id))
    .limit(Math.max(1, Math.min(limit, 1000)));
  const byTrip = new Map<number, number[]>();
  for (const d of due) byTrip.set(d.tripId, [...(byTrip.get(d.tripId) ?? []), d.id]);

  for (const [tripId, ids] of byTrip) {
    // one trip that fails (a lock that would not come) is logged and left for the next run; the
    // others go on, and the counts say what was done. Counted only once its transaction committed
    // (a retried transaction runs its body again).
    try {
      const done = await seatTransaction(database, async (tx) => {
        const n = { holds: 0, requests: 0, enquiries: 0 };
        const trip = await lockTripForSeats(tripId, tx);
        const rows = await tx
          .select({ id: bookings.id, code: bookings.code, enquiryId: bookings.enquiryId })
          .from(bookings)
          .where(and(inArray(bookings.id, ids), eq(bookings.status, 'held'), lte(bookings.holdExpiresAt, now)))
          .orderBy(asc(bookings.id))
          .for('update');
        for (const b of rows) {
          n.requests += await lapseRequests(b.id, now, tx, 'The hold ran out');
          await removeLegs(tx, { bookingId: b.id });
          await tx.update(bookings).set({ status: 'expired' }).where(eq(bookings.id, b.id));
          await tx.insert(bookingEvents).values({ bookingId: b.id, kind: 'expired', byUser: null, createdAt: now });
          await logActivity(null, 'expire_hold', 'booking', b.id, { code: b.code, tripId: trip.id, busCode: trip.busCode }, tx);
          if (await enquiryBackToClaimed(b.enquiryId, 'hold_expired', 'The hold ran out before payment', null, now, tx)) n.enquiries++;
          if (isId(b.enquiryId)) await systemLine(b.enquiryId, 'Hold expired', tx);
          n.holds++;
        }
        await releaseExpired(trip.id, now, tx);
        return n;
      });
      out.holds += done.holds;
      out.requests += done.requests;
      out.enquiries += done.enquiries;
    } catch (error) {
      logError(`sweepExpired: trip ${tripId} left for the next run`, error);
    }
  }
  try {
    await expirePayRequests(now, database);
  } catch (error) {
    logError('sweepExpired: pay requests left for the next run', error);
  }
  out.enquiries += await closePastEnquiries(now, database, limit, tripId);
  return out;
}

/**
 * A held booking of an enquiry went (let go, or its hold ran out): the enquiry goes back to "picked
 * up" with an event, so whoever has it can hold seats again. Only from seats held or payment check.
 * Called inside the trip's seat transaction, after the booking. Returns whether it moved.
 */
async function enquiryBackToClaimed(enquiryId: number | null, kind: string, text: string, byUser: number | null, now: Date, tx: DbOrTx): Promise<boolean> {
  if (!isId(enquiryId)) return false;
  const [e] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, enquiryId)).for('update');
  if (!e || (e.status !== 'seats_held' && e.status !== 'payment_check')) return false;
  await tx.update(enquiries).set({ status: 'claimed' }).where(eq(enquiries.id, enquiryId));
  await tx.insert(enquiryEvents).values({ enquiryId, kind, text, byUser, createdAt: now });
  return true;
}

/**
 * Enquiries still open when their bus has reached the customer's boarding stop: nobody can sell those
 * seats any more, so they close (`expired`, "Closed" on My trips) with an event. A held booking of
 * theirs runs out on its own. Returns how many closed.
 */
async function closePastEnquiries(now: Date, database: DbOrTx, limit: number, tripId?: number): Promise<number> {
  const due = await database
    .select({ id: enquiries.id })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(stops, and(eq(stops.routeId, trips.routeId), eq(stops.seq, enquiries.fromSeq)))
    .where(
      and(
        inArray(enquiries.status, [...OPEN_ENQUIRY]),
        sql`DATE_ADD(${trips.departAt}, INTERVAL ${stops.minutesFromStart} MINUTE) <= ${now}`,
        isId(tripId) ? eq(enquiries.tripId, tripId) : undefined,
      ),
    )
    .orderBy(asc(enquiries.id))
    .limit(Math.max(1, Math.min(limit, 1000)));
  let closed = 0;
  for (const d of due) {
    try {
      const moved = await database.transaction(async (tx) => {
        const [e] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, d.id)).for('update');
        if (!e || !OPEN_ENQUIRY.includes(e.status)) return false;
        await tx.update(enquiries).set({ status: 'expired' }).where(eq(enquiries.id, d.id));
        await tx.insert(enquiryEvents).values({ enquiryId: d.id, kind: 'expired', text: 'The bus left before a ticket was issued', byUser: null, createdAt: now });
        await logActivity(null, 'expire_enquiry', 'enquiry', d.id, { from: e.status }, tx);
        return true;
      });
      if (moved) closed++;
    } catch (error) {
      logError(`sweepExpired: enquiry ${d.id} left for the next run`, error);
    }
  }
  return closed;
}
