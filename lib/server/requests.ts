import { and, asc, eq, gt, inArray, lte, ne, sql } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingEvents, bookingItems, bookingPassengers, bookings, buses, routes, seatLegs, seatRequests, seats, stops, trips, users } from '@/lib/db/schema';
import { seatClassOf, type SeatClass } from '@/lib/domain/fares';
import { deckSizes, type Deck, type DeckSizes, type SeatKind } from '@/lib/domain/layout';
import { seatState } from '@/lib/domain/segments';
import { formatIstTime } from '@/lib/format';
import type { Role, SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import {
  BookingError,
  MAX_EXTRA_SEATS,
  QUOTA,
  busSeats,
  checkSellable,
  legsBySeat,
  lockBooking,
  lockTripForSeats,
  partWords,
  placeLeg,
  releaseExpired,
  removeLegs,
  seatTransaction,
  type LockedTrip,
} from '@/lib/server/holds';
import { getSettings } from '@/lib/server/settings';

/* Seat requests: a partly free seat picked by admin or the ticket team waits for the trip's
   conductor. He sees it at once; once `escalates_at` passes (Settings: requestEscalate...) admin and
   the team see it too, and whoever acts first decides. A request lasts as long as its booking's hold.

   Approving books only the free run (the request leg becomes a hold leg) and needs the rest of the
   passenger's way covered by up to two extra seats, held at ₹0 for the same passenger. Declining
   takes that seat (its leg and its item, and its fare off the total) out of the booking, which stays
   on hold so staff can pick another seat. Every decision runs in a seatTransaction in the lock order
   (trip, then booking, then the request row), so two people deciding at once get exactly one
   outcome: the second reads "Already decided by Ravi". */

const MIN = 60_000;

type Run = { from: number; to: number };

/**
 * The stretches of the asked part no seat of the passenger covers yet: the asked part less the free
 * run and any seat added for them while the request waited (in order; none when all is covered).
 */
export function restOfTheWay(ask: Run, covered: Run[]): Run[] {
  const out: Run[] = [];
  let at = ask.from;
  for (const r of [...covered].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const from = Math.max(r.from, ask.from);
    const to = Math.min(r.to, ask.to);
    if (to <= from) continue;
    if (from > at) out.push({ from: at, to: from });
    at = Math.max(at, to);
  }
  if (at < ask.to) out.push({ from: at, to: ask.to });
  return out;
}

const NO_REQUEST = 'We could not find that request.';
/** After an approval the hold lasts at least this long from now (or the admin's hold time, if shorter). */
const APPROVAL_HOLD_MINUTES = 10;
const NOT_STAFF = 'Only the trip’s conductor, the admin and the ticket team decide seat requests.';
const RAN_OUT = 'This hold has run out, so the request lapsed. Hold the seats again.';
const LET_GO = 'This hold was let go, so the request is closed.';

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const fail = (field: string, message: string): never => {
  throw new BookingError({ [field]: message });
};

export type RequestStop = { seq: number; city: string; at: Date };

export type RequestCard = {
  id: number;
  tripId: number;
  bookingId: number;
  departAt: Date;
  /** When the passenger boards (the asked part's first stop). */
  boardAt: Date;
  routeName: string;
  busCode: string;
  seatLabel: string;
  ask: { fromSeq: number; toSeq: number; fromCity: string; toCity: string };
  free: { fromSeq: number; toSeq: number; fromCity: string; toCity: string };
  /** What still needs a second seat: the asked part less the free run and the passenger's other seats. */
  remainder: { fromSeq: number; toSeq: number; fromCity: string; toCity: string }[];
  /** Seats the passenger already has on this booking for other stretches (added while the request waited). */
  covered: { label: string; fromSeq: number; toSeq: number; fromCity: string; toCity: string }[];
  /** The asked part's stops, in order, for the route line. */
  stops: RequestStop[];
  passenger: { name: string; age: number };
  bookingCode: string;
  askedBy: { name: string; role: Role };
  createdAt: Date;
  escalatesAt: Date;
  escalated: boolean;
  expiresAt: Date;
};

/** Which pending requests a viewer is the one to decide: the trip's conductor at once, admin and team once escalated. */
function whoSees(viewer: SessionUser, now: Date) {
  const live = and(eq(seatRequests.status, 'pending'), eq(bookings.status, 'held'), gt(bookings.holdExpiresAt, now), ne(trips.status, 'cancelled'));
  if (viewer?.role === 'conductor' && isId(viewer.id)) return and(live, eq(trips.conductorId, viewer.id));
  if (viewer?.role === 'admin' || viewer?.role === 'team') return and(live, lte(seatRequests.escalatesAt, now));
  return null;
}

/**
 * The seat requests waiting for this viewer, soonest boarding first: on trips he conducts for a
 * conductor; for admin and the team, those past `escalates_at`. Only while the booking's hold lasts.
 */
export async function requestsWaiting(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<RequestCard[]> {
  const where = whoSees(viewer, now);
  if (!where) return [];
  const rows = await database
    .select({
      id: seatRequests.id,
      tripId: seatRequests.tripId,
      bookingId: seatRequests.bookingId,
      askFrom: seatRequests.askFrom,
      askTo: seatRequests.askTo,
      freeFrom: seatRequests.freeFrom,
      freeTo: seatRequests.freeTo,
      createdAt: seatRequests.createdAt,
      escalatesAt: seatRequests.escalatesAt,
      departAt: trips.departAt,
      routeId: trips.routeId,
      routeName: routes.name,
      busCode: buses.code,
      seatLabel: seats.label,
      seatId: seatRequests.seatId,
      passengerId: seatRequests.passengerId,
      passengerName: bookingPassengers.name,
      passengerAge: bookingPassengers.age,
      code: bookings.code,
      expiresAt: bookings.holdExpiresAt,
      askedByName: users.name,
      askedByRole: users.role,
    })
    .from(seatRequests)
    .innerJoin(bookings, eq(bookings.id, seatRequests.bookingId))
    .innerJoin(trips, eq(trips.id, seatRequests.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(seats, eq(seats.id, seatRequests.seatId))
    .innerJoin(bookingPassengers, eq(bookingPassengers.id, seatRequests.passengerId))
    .innerJoin(users, eq(users.id, seatRequests.askedBy))
    .where(where)
    .orderBy(asc(trips.departAt), asc(seatRequests.createdAt), asc(seatRequests.id))
    .limit(200);
  if (rows.length === 0) return [];

  const routeIds = [...new Set(rows.map((r) => r.routeId))];
  const stopRows = await database
    .select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, minutesFromStart: stops.minutesFromStart })
    .from(stops)
    .where(inArray(stops.routeId, routeIds))
    .orderBy(asc(stops.routeId), asc(stops.seq));
  // each passenger's other seats on the booking (a seat added for the rest while the request waited)
  const itemRows = await database
    .select({ passengerId: bookingItems.passengerId, seatId: bookingItems.seatId, label: bookingItems.seatLabel, fromSeq: bookingItems.fromSeq, toSeq: bookingItems.toSeq })
    .from(bookingItems)
    .where(inArray(bookingItems.passengerId, [...new Set(rows.map((r) => r.passengerId))]));

  const cards = rows.map((r): RequestCard => {
    const mine = stopRows.filter((s) => s.routeId === r.routeId);
    const at = (seq: number) => new Date(r.departAt.getTime() + (mine.find((s) => s.seq === seq)?.minutesFromStart ?? 0) * MIN);
    const city = (seq: number) => mine.find((s) => s.seq === seq)?.city ?? `stop ${seq + 1}`;
    const run = (from: number, to: number) => ({ fromSeq: from, toSeq: to, fromCity: city(from), toCity: city(to) });
    const others = itemRows.filter((i) => i.passengerId === r.passengerId && !(i.seatId === r.seatId && i.fromSeq === r.freeFrom && i.toSeq === r.freeTo));
    return {
      id: r.id,
      tripId: r.tripId,
      bookingId: r.bookingId,
      departAt: r.departAt,
      boardAt: at(r.askFrom),
      routeName: r.routeName,
      busCode: r.busCode,
      seatLabel: r.seatLabel,
      ask: run(r.askFrom, r.askTo),
      free: run(r.freeFrom, r.freeTo),
      remainder: restOfTheWay({ from: r.askFrom, to: r.askTo }, [{ from: r.freeFrom, to: r.freeTo }, ...others.map((o) => ({ from: o.fromSeq, to: o.toSeq }))]).map((p) => run(p.from, p.to)),
      covered: others.map((o) => ({ label: o.label, ...run(o.fromSeq, o.toSeq) })),
      stops: mine.filter((s) => s.seq >= r.askFrom && s.seq <= r.askTo).map((s) => ({ seq: s.seq, city: s.city, at: at(s.seq) })),
      passenger: { name: r.passengerName, age: r.passengerAge },
      bookingCode: r.code,
      askedBy: { name: r.askedByName, role: r.askedByRole },
      createdAt: r.createdAt,
      escalatesAt: r.escalatesAt,
      escalated: r.escalatesAt.getTime() <= now.getTime(),
      expiresAt: r.expiresAt!,
    };
  });
  // soonest boarding first (a later stop of an earlier bus can board after a later bus leaves)
  return cards.sort((a, b) => a.boardAt.getTime() - b.boardAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
}

/** How many requests wait for this viewer (the nav badge, step 6). */
export async function requestCount(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<number> {
  const where = whoSees(viewer, now);
  if (!where) return 0;
  const [row] = await database
    .select({ n: sql<number>`count(*)` })
    .from(seatRequests)
    .innerJoin(bookings, eq(bookings.id, seatRequests.bookingId))
    .innerJoin(trips, eq(trips.id, seatRequests.tripId))
    .where(where);
  return Number(row?.n ?? 0);
}

/* ---------- who decides ---------- */

/**
 * May this person decide a request on this trip now: the trip's own conductor at any time, admin and
 * the team once it has escalated. Asked straight after the trip lock: another trip's conductor learns
 * nothing about the request.
 */
function decider(actor: SessionUser, trip: LockedTrip, escalatesAt: Date, now: Date): 'admin' | 'team' | 'conductor' {
  if (actor?.role === 'conductor') {
    // as if there were no such request: another trip's conductor learns nothing about it
    if (trip.conductorId !== actor.id) fail('form', NO_REQUEST);
    return 'conductor';
  }
  if (actor?.role === 'admin' || actor?.role === 'team') {
    if (escalatesAt.getTime() > now.getTime()) {
      fail('form', `The conductor has until ${formatIstTime(escalatesAt)} to answer. If they have not by then, it comes to you too.`);
    }
    return actor.role;
  }
  return fail('form', NOT_STAFF);
}

/** The request row, read without a lock: which trip to lock first. */
async function peekRequest(requestId: number, database: DbOrTx) {
  if (!isId(requestId)) fail('form', NO_REQUEST);
  const [r] = await database.select({ tripId: seatRequests.tripId, escalatesAt: seatRequests.escalatesAt }).from(seatRequests).where(eq(seatRequests.id, requestId)).limit(1);
  if (!r) fail('form', NO_REQUEST);
  return r!;
}

/* ---------- the seats for the rest of the way (the approve sheet) ---------- */

export type ApproveSeat = {
  label: string;
  kind: SeatKind;
  deck: Deck;
  row: number;
  col: number;
  isDouble: boolean;
  seatClass: SeatClass;
  quota: boolean;
  /** Per piece of the rest of the way: whether this viewer may give this seat for it. */
  free: boolean[];
};

export type ApproveChoices = {
  requestId: number;
  seatLabel: string;
  passenger: string;
  /** What still needs a seat; empty when seats added while it waited already cover the rest. */
  remainder: { fromSeq: number; toSeq: number; fromCity: string; toCity: string }[];
  /** The passenger's other seats on the booking, for "Already covered by S5". */
  covered: { label: string; fromSeq: number; toSeq: number; fromCity: string; toCity: string }[];
  decks: DeckSizes;
  seats: ApproveSeat[];
  /** A seat free for all of the rest, of the asked seat's class when there is one; null when none is. */
  suggest: string | null;
};

/**
 * What the approve sheet shows: the bus's seats and, for each piece of the rest of the passenger's
 * way, whether each is free for it (a quota seat only for the trip's conductor). Null when the
 * viewer may not decide this request now, or it no longer waits. Read only.
 */
export async function approveChoices(requestId: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<ApproveChoices | null> {
  if (!isId(requestId)) return null;
  const [r] = await database
    .select({
      id: seatRequests.id,
      tripId: seatRequests.tripId,
      status: seatRequests.status,
      askFrom: seatRequests.askFrom,
      askTo: seatRequests.askTo,
      freeFrom: seatRequests.freeFrom,
      freeTo: seatRequests.freeTo,
      escalatesAt: seatRequests.escalatesAt,
      seatId: seatRequests.seatId,
      bookingId: seatRequests.bookingId,
      passengerId: seatRequests.passengerId,
      bookingStatus: bookings.status,
      expiresAt: bookings.holdExpiresAt,
      passenger: bookingPassengers.name,
      busId: trips.busId,
      routeId: trips.routeId,
      conductorId: trips.conductorId,
      tripStatus: trips.status,
    })
    .from(seatRequests)
    .innerJoin(bookings, eq(bookings.id, seatRequests.bookingId))
    .innerJoin(trips, eq(trips.id, seatRequests.tripId))
    .innerJoin(bookingPassengers, eq(bookingPassengers.id, seatRequests.passengerId))
    .where(eq(seatRequests.id, requestId))
    .limit(1);
  if (!r || r.status !== 'pending' || r.bookingStatus !== 'held' || !r.expiresAt || r.expiresAt.getTime() <= now.getTime() || r.tripStatus === 'cancelled') return null;
  const ownConductor = viewer?.role === 'conductor' && r.conductorId === viewer.id;
  const escalatedFor = (viewer?.role === 'admin' || viewer?.role === 'team') && r.escalatesAt.getTime() <= now.getTime();
  if (!ownConductor && !escalatedFor) return null;

  const [seatRows, legRows, stopRows, itemRows] = await Promise.all([
    database
      .select({ id: seats.id, label: seats.label, kind: seats.kind, deck: seats.deck, row: seats.row, col: seats.col, isDouble: seats.isDouble, isQuota: seats.isQuota })
      .from(seats)
      .where(eq(seats.busId, r.busId))
      .orderBy(asc(seats.deck), asc(seats.row), asc(seats.col)),
    database.select({ seatId: seatLegs.seatId, fromSeq: seatLegs.fromSeq, toSeq: seatLegs.toSeq, kind: seatLegs.kind, expiresAt: seatLegs.expiresAt }).from(seatLegs).where(eq(seatLegs.tripId, r.tripId)),
    database.select({ seq: stops.seq, city: stops.city }).from(stops).where(eq(stops.routeId, r.routeId)).orderBy(asc(stops.seq)),
    database
      .select({ seatId: bookingItems.seatId, label: bookingItems.seatLabel, fromSeq: bookingItems.fromSeq, toSeq: bookingItems.toSeq })
      .from(bookingItems)
      .where(and(eq(bookingItems.bookingId, r.bookingId), eq(bookingItems.passengerId, r.passengerId))),
  ]);
  const city = (seq: number) => stopRows.find((s) => s.seq === seq)?.city ?? `stop ${seq + 1}`;
  const others = itemRows.filter((i) => !(i.seatId === r.seatId && i.fromSeq === r.freeFrom && i.toSeq === r.freeTo));
  const pieces = restOfTheWay({ from: r.askFrom, to: r.askTo }, [{ from: r.freeFrom, to: r.freeTo }, ...others.map((o) => ({ from: o.fromSeq, to: o.toSeq }))]);
  const asked = seatRows.find((s) => s.id === r.seatId);
  const askedClass = asked ? seatClassOf(asked) : null;

  const list: ApproveSeat[] = seatRows.map((s) => {
    const legs = legRows.filter((l) => l.seatId === s.id);
    const quota = Boolean(s.isQuota);
    return {
      label: s.label,
      kind: s.kind,
      deck: s.deck,
      row: s.row,
      col: s.col,
      isDouble: Boolean(s.isDouble),
      seatClass: seatClassOf(s),
      quota,
      free: pieces.map((p) => (!quota || ownConductor) && s.id !== r.seatId && seatState(legs, p, now).state === 'free'),
    };
  });
  const forAll = list.filter((s) => s.free.length > 0 && s.free.every(Boolean));
  const suggest = (forAll.find((s) => s.seatClass === askedClass && !s.quota) ?? forAll.find((s) => !s.quota) ?? forAll[0])?.label ?? null;
  return {
    requestId: r.id,
    seatLabel: asked?.label ?? '',
    passenger: r.passenger,
    remainder: pieces.map((p) => ({ fromSeq: p.from, toSeq: p.to, fromCity: city(p.from), toCity: city(p.to) })),
    covered: others.map((o) => ({ label: o.label, fromSeq: o.fromSeq, toSeq: o.toSeq, fromCity: city(o.fromSeq), toCity: city(o.toSeq) })),
    decks: deckSizes(seatRows),
    seats: list,
    suggest,
  };
}

/* ---------- deciding ---------- */

export type Decision = { approve: true; extra: { label: string; fromSeq: number; toSeq: number }[] } | { approve: false; reason?: string };

type Extra = { label: string; from: number; to: number };

/** The decision as sent, checked for shape before any lock. */
function readDecision(decision: Decision): { approve: true; extra: Extra[] } | { approve: false; reason: string | null } {
  const d = (decision !== null && typeof decision === 'object' ? decision : {}) as Record<string, unknown>;
  if (d.approve !== true) {
    const reason = typeof d.reason === 'string' ? d.reason.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    return { approve: false, reason: reason || null };
  }
  const raw = Array.isArray(d.extra) ? d.extra : [];
  if (raw.length > 2 * MAX_EXTRA_SEATS) fail('seats', `One passenger can have at most ${MAX_EXTRA_SEATS} extra seats.`);
  const extra: Extra[] = raw.map((x) => {
    const o = (x !== null && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const label = typeof o.label === 'string' ? o.label.trim().toUpperCase().slice(0, 16) : '';
    const from = typeof o.fromSeq === 'number' && Number.isSafeInteger(o.fromSeq) ? o.fromSeq : null;
    const to = typeof o.toSeq === 'number' && Number.isSafeInteger(o.toSeq) ? o.toSeq : null;
    if (!label) fail('seats', 'Pick a seat on the map.');
    if (from === null || to === null || from >= to) fail('seats', `Pick where ${label} starts and ends.`);
    return { label, from: from!, to: to! };
  });
  return { approve: true, extra };
}

/**
 * Approve or decline a seat request, for the trip's conductor (any time) or, once it escalated,
 * admin and the team. Approving needs `extra` seats that cover the rest of the passenger's way
 * exactly (up to two seats; one seat may cover both pieces of a rest in two pieces), and extends
 * the booking's hold to at least APPROVAL_HOLD_MINUTES from now so the team has time to take the
 * payment. Returns when the hold now runs out. Throws a BookingError with a readable message for
 * anything people can fix; nothing is written then.
 */
export async function decideRequest(
  requestId: number,
  decision: Decision,
  actor: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ holdExpiresAt: Date | null }> {
  const d = readDecision(decision);
  const peek = await peekRequest(requestId, database);
  return seatTransaction(database, async (tx) => {
    const rules = await getSettings(tx);
    const trip = await lockTripForSeats(peek.tripId, tx, [actor?.id]);
    // who may decide comes first: someone who may not learns nothing about the request
    const role = decider(actor, trip, peek.escalatesAt, now);
    // trip, then booking, then the request row (the lock order)
    const [{ bookingId }] = await tx.select({ bookingId: seatRequests.bookingId }).from(seatRequests).where(eq(seatRequests.id, requestId));
    const b = await lockBooking(bookingId, trip.id, tx);
    const [r] = await tx.select().from(seatRequests).where(eq(seatRequests.id, requestId)).for('update');
    if (!r || r.tripId !== trip.id) fail('form', NO_REQUEST);

    if (r.status === 'approved' || r.status === 'declined') {
      const [who] = r.decidedBy ? await tx.select({ name: users.name }).from(users).where(eq(users.id, r.decidedBy)).limit(1) : [];
      fail('form', `Already decided by ${who?.name ?? 'someone else'}: ${r.status === 'approved' ? 'they approved it' : 'they declined it'}.`);
    }
    if (b.status === 'released') fail('form', LET_GO);
    if (r.status === 'lapsed' || b.status !== 'held' || !b.holdExpiresAt || b.holdExpiresAt.getTime() <= now.getTime()) fail('form', RAN_OUT);
    if (trip.status === 'cancelled') fail('form', 'This trip has been cancelled.');

    await releaseExpired(trip.id, now, tx);
    const [reqLegs, items, [person], [seat]] = await Promise.all([
      tx.select({ id: seatLegs.id }).from(seatLegs).where(and(eq(seatLegs.requestId, r.id), eq(seatLegs.kind, 'request'))),
      tx.select().from(bookingItems).where(eq(bookingItems.bookingId, b.id)).orderBy(asc(bookingItems.id)),
      tx.select({ name: bookingPassengers.name }).from(bookingPassengers).where(eq(bookingPassengers.id, r.passengerId)).limit(1),
      tx.select({ label: seats.label }).from(seats).where(eq(seats.id, r.seatId)).limit(1),
    ]);
    const label = seat?.label ?? 'The seat';
    const item = items.find((i) => i.passengerId === r.passengerId && i.seatId === r.seatId && i.fromSeq === r.freeFrom && i.toSeq === r.freeTo);
    if (reqLegs.length === 0 || !item) fail('form', 'This request is no longer waiting. Open the booking to see where it stands.');
    const free = { from: r.freeFrom, to: r.freeTo };

    if (!d.approve) {
      await removeLegs(tx, { legIds: reqLegs.map((l) => l.id) });
      await tx.delete(bookingItems).where(eq(bookingItems.id, item!.id));
      if (item!.farePaise) await tx.update(bookings).set({ totalPaise: Math.max(0, b.totalPaise - item!.farePaise) }).where(eq(bookings.id, b.id));
      await tx.update(seatRequests).set({ status: 'declined', decidedBy: actor.id, decidedAt: now, reason: d.reason }).where(eq(seatRequests.id, r.id));
      await tx.insert(bookingEvents).values({
        bookingId: b.id,
        kind: 'request_declined',
        text: `${label} for ${partWords(trip, free.from, free.to)}${d.reason ? `. ${d.reason}` : ''}`,
        byUser: actor.id,
        createdAt: now,
      });
      await logActivity(actor.id, 'decline_request', 'seat_request', r.id, { code: b.code, tripId: trip.id, seat: label, role, withReason: Boolean(d.reason) }, tx);
      return { holdExpiresAt: b.holdExpiresAt };
    }

    // approving: the trip may still be sold to by this person, and the extra seats cover the rest.
    // Cutoff 0 on purpose: approving answers a request made while sales were open (its seats are
    // already held), so it is not a new sale; addSeatToHold puts a new seat on sale and applies the
    // admin's cutoff. The bus leaving the boarding stop still closes it for admin and the team.
    checkSellable(trip, role, b.fromSeq, b.toSeq, now);
    const extra = d.extra;
    const part = { from: b.fromSeq, to: b.toSeq };
    const theirs = items.filter((i) => i.passengerId === r.passengerId);
    const name = person?.name ?? 'The passenger';
    const extraSeats = new Set([...theirs.filter((i) => i.isExtra).map((i) => i.seatLabel), ...extra.map((x) => x.label)]);
    if (extraSeats.size > MAX_EXTRA_SEATS) fail('seats', `${name} can have at most ${MAX_EXTRA_SEATS} extra seats. Pick a seat that covers more of the way.`);
    if (items.length + extra.length > rules.staffMaxSeats) fail('seats', `One booking can have at most ${rules.staffMaxSeats} ${rules.staffMaxSeats === 1 ? 'seat' : 'seats'}.`);
    for (const x of extra) {
      if (x.from < part.from || x.to > part.to) fail('seats', `${x.label} has to be within ${partWords(trip, part.from, part.to)}.`);
      const mine = theirs.find((i) => i.fromSeq < x.to && x.from < i.toSeq);
      if (mine) fail('seats', `${x.label} covers ${partWords(trip, Math.max(mine.fromSeq, x.from), Math.min(mine.toSeq, x.to))}, where ${name} already has ${mine.seatLabel}. Pick it only for the rest of the way.`);
    }
    // together with the seats the passenger has, the extras cover the part exactly
    const runs = [...theirs.map((i) => ({ label: i.seatLabel, from: i.fromSeq, to: i.toSeq })), ...extra].sort((a, c) => a.from - c.from || a.to - c.to);
    let at = part.from;
    for (const x of runs) {
      if (x.from > at) fail('seats', `Pick a seat for ${partWords(trip, at, x.from)} too.`);
      if (x.from < at) fail('seats', `${x.label} overlaps another seat from ${partWords(trip, x.from, Math.min(at, x.to))}. Give each seat its own part of the way.`);
      at = x.to;
    }
    if (at < part.to) fail('seats', `Pick a seat for ${partWords(trip, at, part.to)} too.`);

    // the request leg comes out and the free run goes back in as a hold (a leg's run is never updated
    // in place); the seat must still be free for it, which the steps key backs up
    await removeLegs(tx, { legIds: reqLegs.map((l) => l.id) });
    const [bySeat, legs] = await Promise.all([busSeats(trip.busId, tx), legsBySeat(trip.id, tx)]);
    if (seatState(legs.get(r.seatId) ?? [], free, now).state !== 'free') fail('seats', `${label} was just taken for part of that trip. Decline the request instead.`);
    const placed = extra.map((x) => {
      const s = bySeat.get(x.label);
      if (!s) fail('seats', `${x.label} is not a seat on this bus.`);
      if (s!.isQuota && role !== 'conductor') fail('seats', QUOTA(s!.label));
      if (seatState(legs.get(s!.id) ?? [], { from: x.from, to: x.to }, now).state !== 'free') {
        fail('seats', `${s!.label} is not free from ${partWords(trip, x.from, x.to)}. Pick another seat.`);
      }
      return { ...x, seat: s! };
    });

    // the team needs time to take the payment: the hold lasts at least APPROVAL_HOLD_MINUTES (or the
    // admin's whole hold time, if shorter) from now, never less than it already had
    const floor = now.getTime() + Math.min(APPROVAL_HOLD_MINUTES, rules.holdMinutes) * MIN;
    const holdExpiresAt = new Date(Math.max(b.holdExpiresAt!.getTime(), floor));
    await placeLeg(tx, {
      tripId: trip.id,
      seatId: r.seatId,
      seatLabel: label,
      fromSeq: free.from,
      toSeq: free.to,
      kind: 'hold',
      expiresAt: holdExpiresAt,
      bookingId: b.id,
      passengerId: r.passengerId,
      createdBy: actor.id,
    });
    for (const p of placed) {
      // the deliberate exception to addSeatToHold's dearest-seat rule (the ledger ruling): the seat
      // the conductor gives for the rest of the way is always a ₹0 extra, so approving never
      // changes what the passenger was quoted
      await tx.insert(bookingItems).values({
        bookingId: b.id,
        passengerId: r.passengerId,
        seatId: p.seat.id,
        seatLabel: p.seat.label,
        seatClass: seatClassOf(p.seat),
        fromSeq: p.from,
        toSeq: p.to,
        farePaise: 0,
        isQuota: p.seat.isQuota,
        isExtra: true,
      });
      await placeLeg(tx, {
        tripId: trip.id,
        seatId: p.seat.id,
        seatLabel: p.seat.label,
        fromSeq: p.from,
        toSeq: p.to,
        kind: 'hold',
        expiresAt: holdExpiresAt,
        bookingId: b.id,
        passengerId: r.passengerId,
        createdBy: actor.id,
      });
    }
    // every other live leg of the booking (its other seats, its other requests) moves with the hold
    if (holdExpiresAt.getTime() !== b.holdExpiresAt!.getTime()) {
      await tx
        .update(seatLegs)
        .set({ expiresAt: holdExpiresAt })
        .where(and(eq(seatLegs.bookingId, b.id), inArray(seatLegs.kind, ['hold', 'request'])));
      await tx.update(bookings).set({ holdExpiresAt }).where(eq(bookings.id, b.id));
    }
    await tx.update(seatRequests).set({ status: 'approved', decidedBy: actor.id, decidedAt: now }).where(eq(seatRequests.id, r.id));
    const withExtra = placed.length ? `, with ${placed.map((p) => `${p.seat.label} for ${partWords(trip, p.from, p.to)}`).join(' and ')}` : '';
    await tx.insert(bookingEvents).values({
      bookingId: b.id,
      kind: 'request_approved',
      text: `${label} for ${partWords(trip, free.from, free.to)}${withExtra}; hold until ${formatIstTime(holdExpiresAt)}`,
      byUser: actor.id,
      createdAt: now,
    });
    await logActivity(
      actor.id,
      'approve_request',
      'seat_request',
      r.id,
      { code: b.code, tripId: trip.id, seat: label, extra: placed.map((p) => ({ seat: p.seat.label, fromSeq: p.from, toSeq: p.to })), role, holdExpiresAt: holdExpiresAt.toISOString() },
      tx,
    );
    return { holdExpiresAt };
  });
}
