import { and, asc, count, desc, eq, gt, inArray, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingEvents, bookingPassengers, bookings, buses, cancellations, routes, stops, trips, users } from '@/lib/db/schema';
import { cleanUtr } from '@/lib/domain/booking';
import { refundFor } from '@/lib/domain/refunds';
import { formatRupees } from '@/lib/format';
import type { Role, SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { reverseCommission } from '@/lib/server/commission';
import { BookingError, atStop, cityAt, lockBooking, lockTripForSeats, removeLegs, seatTransaction, type LockedTrip } from '@/lib/server/holds';
import { notify } from '@/lib/server/notifications';
import { getSettings } from '@/lib/server/settings';

/* Cancelling a whole booking (step 8). Anyone with the ticket's right to ask (its customer, the agent
   who referred it, admin, the ticket team, the trip's conductor) requests; the percent and refund are
   fixed then, from the refund tiers by hours before the passenger's boarding. Admin, the team or the
   trip's conductor approve (the seats free at once, the booking is cancelled, the agent's commission
   is reversed) or decline with a reason; the office then records the refund paid by UPI.

   Every write runs in a seatTransaction and locks in the one order: trip (bus, route, people first)
   → booking → (the cancellation row is read under the booking lock: every writer of it holds that
   lock first) → seat legs → commission. Refusals are BookingErrors with a `form` (or `amount`,
   `note`, `reason`, `utr`) message; nothing is written then. */

export type CancellationStatus = 'requested' | 'approved' | 'declined' | 'refunded';

const NOT_FOUND = 'We could not find that ticket.';
const STAFF: Role[] = ['admin', 'team', 'conductor'];
const MIN = 60_000;

function fail(field: string, message: string): never {
  throw new BookingError({ [field]: message });
}

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const tidy = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, max);
  return s ? s : null;
};

type Owner = { customerId: number | null; agentId: number | null; conductorId: number | null };

/** May this person ask to cancel this booking? Staff (a conductor only on his own trip), its customer, its agent. */
function mayAsk(actor: SessionUser, o: Owner): boolean {
  if (!actor) return false;
  if (actor.role === 'admin' || actor.role === 'team') return true;
  if (actor.role === 'conductor') return o.conductorId === actor.id;
  if (actor.role === 'customer') return o.customerId === actor.id;
  if (actor.role === 'agent') return o.agentId === actor.id;
  return false;
}

/** May this person approve or decline? Admin, the team, the trip's own conductor. */
function mayDecide(actor: SessionUser, conductorId: number | null): boolean {
  if (!actor) return false;
  return actor.role === 'admin' || actor.role === 'team' || (actor.role === 'conductor' && conductorId === actor.id);
}

const isStaff = (actor: SessionUser) => STAFF.includes(actor?.role);

/** The booking with what deciding needs, unlocked: its trip and where the passenger boards. */
async function peekBooking(bookingId: number, database: DbOrTx) {
  if (!isId(bookingId)) return null;
  const [b] = await database
    .select({
      id: bookings.id,
      code: bookings.code,
      status: bookings.status,
      tripId: bookings.tripId,
      fromSeq: bookings.fromSeq,
      totalPaise: bookings.totalPaise,
      customerId: bookings.customerId,
      agentId: bookings.agentId,
      conductorId: trips.conductorId,
      routeId: trips.routeId,
      departAt: trips.departAt,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!b) return null;
  const [s] = await database
    .select({ minutes: stops.minutesFromStart, city: stops.city })
    .from(stops)
    .where(and(eq(stops.routeId, b.routeId), eq(stops.seq, b.fromSeq)))
    .limit(1);
  return { ...b, boardAt: new Date(b.departAt.getTime() + (s?.minutes ?? 0) * MIN), boardCity: s?.city ?? 'the boarding stop' };
}

async function cancellationOf(bookingId: number, database: DbOrTx) {
  const [c] = await database.select().from(cancellations).where(eq(cancellations.bookingId, bookingId)).limit(1);
  return c ?? null;
}

/** Why this booking can't be asked to cancel now, or null when it can. */
function refusal(
  actor: SessionUser,
  b: { status: string; boardAt: Date; boardCity: string },
  existing: { status: CancellationStatus; decisionNote: string | null } | null,
  now: Date,
): string | null {
  if (b.status === 'cancelled') return 'This ticket is already cancelled.';
  if (b.status !== 'confirmed') return 'Only an issued ticket can be cancelled.';
  if (existing && (existing.status === 'requested' || existing.status === 'approved')) return 'Already asked. Our team will get back to you about this ticket.';
  if (existing?.status === 'declined' && !isStaff(actor)) {
    return `We declined cancelling this ticket${existing.decisionNote ? `: ${existing.decisionNote}` : ''}. Call us to talk it through.`;
  }
  if (b.boardAt.getTime() <= now.getTime() && !isStaff(actor)) return `The bus has left ${b.boardCity}, so this ticket can no longer be cancelled here. Call us if something went wrong.`;
  return null;
}

export type CancelPreview = { percent: number; refundPaise: number; hoursBefore: number; totalPaise: number; boardAt: Date; allowed: boolean; why: string | null };

/** What cancelling now would give back, and whether this person may ask. Read only. */
export async function cancellationPreview(bookingId: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<CancelPreview> {
  const b = await peekBooking(bookingId, database);
  if (!b || !mayAsk(viewer, b)) fail('form', NOT_FOUND);
  const [existing, rules] = await Promise.all([cancellationOf(b!.id, database), getSettings(database)]);
  const r = refundFor(b!.totalPaise, b!.boardAt, now, rules.cancellationTiers);
  const why = refusal(viewer, b!, existing, now);
  return { ...r, totalPaise: b!.totalPaise, boardAt: b!.boardAt, allowed: why === null, why };
}

/** The booking's trip, locked, then the booking: every write here starts so. */
async function lockForCancel(bookingId: number, actor: SessionUser, tx: DbOrTx): Promise<{ trip: LockedTrip; b: typeof bookings.$inferSelect }> {
  const [peek] = await tx.select({ tripId: bookings.tripId }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!peek) fail('form', NOT_FOUND);
  const trip = await lockTripForSeats(peek!.tripId, tx, [actor?.id]);
  const b = await lockBooking(bookingId, trip.id, tx);
  return { trip, b };
}

/**
 * Ask to cancel a whole booking. The percent and refund are fixed now and stored. A customer or agent
 * may not ask after boarding (staff may, at 0 %: a no-show), nor again after a decline (staff may).
 */
export async function requestCancellation(
  bookingId: number,
  reason: string | null,
  actor: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ id: number; percent: number; refundPaise: number }> {
  if (!isId(bookingId) || !actor) fail('form', NOT_FOUND);
  return seatTransaction(database, async (tx) => {
    const { trip, b } = await lockForCancel(bookingId, actor, tx);
    if (!mayAsk(actor, { customerId: b.customerId, agentId: b.agentId, conductorId: trip.conductorId })) fail('form', NOT_FOUND);
    const boardAt = atStop(trip, b.fromSeq);
    const existing = await cancellationOf(b.id, tx);
    const why = refusal(actor, { status: b.status, boardAt, boardCity: cityAt(trip, b.fromSeq) }, existing, now);
    if (why) fail('form', why);
    const rules = await getSettings(tx);
    const r = refundFor(b.totalPaise, boardAt, now, rules.cancellationTiers);
    const row = {
      requestedBy: actor.id,
      reason: tidy(reason, 300),
      requestedAt: now,
      hoursBefore: r.hoursBefore,
      percent: r.percent,
      quotedPaise: r.refundPaise,
      refundPaise: r.refundPaise,
      status: 'requested' as const,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      refundUtr: null,
      refundNote: null,
      refundedBy: null,
      refundedAt: null,
    };
    let id: number;
    if (existing) {
      // a declined request asked again by staff: the same row, fresh
      await tx.update(cancellations).set(row).where(eq(cancellations.id, existing.id));
      id = existing.id;
    } else {
      const [res] = await tx.insert(cancellations).values({ bookingId: b.id, ...row });
      id = Number(res.insertId);
    }
    await tx.insert(bookingEvents).values({
      bookingId: b.id,
      kind: 'cancel_requested',
      text: `Asked to cancel: ${formatRupees(r.refundPaise)} back (${r.percent} %)${row.reason ? `. ${row.reason}` : ''}`.slice(0, 500),
      byUser: actor.id,
      createdAt: now,
    });
    await logActivity(actor.id, 'request_cancellation', 'booking', b.id, { code: b.code, busCode: trip.busCode, percent: r.percent, refundPaise: r.refundPaise }, tx);
    if (!isStaff(actor) || actor.role === 'conductor') {
      await notify(
        { roles: ['team', 'admin'] },
        { kind: 'cancellation_request', text: `Cancel ${b.code}? ${formatRupees(r.refundPaise)} back (${r.percent} %)`, href: '/team/cancellations', actorId: actor.id },
        tx,
      );
    }
    return { id, percent: r.percent, refundPaise: r.refundPaise };
  });
}

/** The cancellation and its booking id, unlocked: which booking (and trip) to lock first. */
async function peekCancellation(id: number, database: DbOrTx) {
  if (!isId(id)) fail('form', 'We could not find that cancellation.');
  const [c] = await database.select({ bookingId: cancellations.bookingId }).from(cancellations).where(eq(cancellations.id, id)).limit(1);
  if (!c) fail('form', 'We could not find that cancellation.');
  return c!.bookingId;
}

const STATUS_DONE: Record<Exclude<CancellationStatus, 'requested'>, string> = {
  approved: 'This cancellation is already approved.',
  declined: 'This cancellation was already declined.',
  refunded: 'This cancellation is done: the refund is recorded.',
};

/**
 * Approve: the seats free at once, the booking is cancelled, the agent's commission is reversed. The
 * refund stays the one quoted unless `refundPaise` changes it, which needs a note. A refund of ₹0 is
 * done at once (nothing to pay back).
 */
export async function approveCancellation(
  id: number,
  input: { refundPaise?: number; note?: string },
  actor: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<void> {
  const bookingId = await peekCancellation(id, database);
  await seatTransaction(database, async (tx) => {
    const { trip, b } = await lockForCancel(bookingId, actor, tx);
    if (!mayDecide(actor, trip.conductorId)) fail('form', 'Only the admin, the ticket team and the trip’s conductor decide on cancellations.');
    const [c] = await tx.select().from(cancellations).where(eq(cancellations.id, id)).limit(1);
    if (!c || c.bookingId !== b.id) fail('form', 'We could not find that cancellation.');
    if (c!.status !== 'requested') fail('form', STATUS_DONE[c!.status]);
    if (b.status !== 'confirmed') fail('form', 'This booking is no longer an issued ticket.');
    const note = tidy(input?.note, 300);
    let amount = c!.refundPaise;
    if (input?.refundPaise !== undefined) {
      const a = input.refundPaise;
      if (typeof a !== 'number' || !Number.isSafeInteger(a) || a < 0 || a > b.totalPaise) fail('amount', `Pick a refund from ₹0 to ${formatRupees(b.totalPaise)}.`);
      amount = a;
    }
    if (amount !== c!.quotedPaise && (!note || note.length < 3)) fail('note', `Say why the refund is not the ${formatRupees(c!.quotedPaise)} quoted.`);

    await removeLegs(tx, { bookingId: b.id });
    await tx.update(bookings).set({ status: 'cancelled' }).where(eq(bookings.id, b.id));
    const nothing = amount === 0;
    await tx
      .update(cancellations)
      .set({
        status: nothing ? 'refunded' : 'approved',
        refundPaise: amount,
        decidedBy: actor.id,
        decidedAt: now,
        decisionNote: note,
        ...(nothing ? { refundedBy: actor.id, refundedAt: now, refundNote: 'Nothing to refund' } : {}),
      })
      .where(eq(cancellations.id, c!.id));
    await tx.insert(bookingEvents).values({
      bookingId: b.id,
      kind: 'cancelled',
      text: `Cancelled. ${nothing ? 'No refund' : `Refund ${formatRupees(amount)}`}${note ? `. ${note}` : ''}`.slice(0, 500),
      byUser: actor.id,
      createdAt: now,
    });
    await logActivity(actor.id, 'approve_cancellation', 'booking', b.id, { code: b.code, busCode: trip.busCode, refundPaise: amount, quotedPaise: c!.quotedPaise }, tx);
    // the agent's commission goes back with the booking (Area C), in this same transaction
    await reverseCommission(b.id, actor.id, now, tx);
  });
}

/** Decline, with a reason the customer will read. The booking stays an issued ticket. */
export async function declineCancellation(id: number, reason: string, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  const text = tidy(reason, 300);
  if (!text || text.length < 3) fail('reason', 'Say why, in a few words. The customer reads it.');
  const bookingId = await peekCancellation(id, database);
  await seatTransaction(database, async (tx) => {
    const { trip, b } = await lockForCancel(bookingId, actor, tx);
    if (!mayDecide(actor, trip.conductorId)) fail('form', 'Only the admin, the ticket team and the trip’s conductor decide on cancellations.');
    const [c] = await tx.select().from(cancellations).where(eq(cancellations.id, id)).limit(1);
    if (!c || c.bookingId !== b.id) fail('form', 'We could not find that cancellation.');
    if (c!.status !== 'requested') fail('form', STATUS_DONE[c!.status]);
    await tx.update(cancellations).set({ status: 'declined', decidedBy: actor.id, decidedAt: now, decisionNote: text }).where(eq(cancellations.id, c!.id));
    await tx.insert(bookingEvents).values({ bookingId: b.id, kind: 'cancel_declined', text: `Cancellation declined: ${text}`.slice(0, 500), byUser: actor.id, createdAt: now });
    await logActivity(actor.id, 'decline_cancellation', 'booking', b.id, { code: b.code, busCode: trip.busCode }, tx);
  });
}

/** "Refund paid": the office paid it back by UPI (the 12-digit reference is optional). Admin and the team. */
export async function recordRefund(id: number, input: { utr?: string; note?: string }, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  if (actor?.role !== 'admin' && actor?.role !== 'team') fail('form', 'Only the admin and the ticket team record refunds.');
  const u = cleanUtr(input?.utr);
  if (!u.ok) fail('utr', u.error);
  const utr = u.ok ? u.utr : null;
  const note = tidy(input?.note, 300);
  const bookingId = await peekCancellation(id, database);
  await seatTransaction(database, async (tx) => {
    const { trip, b } = await lockForCancel(bookingId, actor, tx);
    const [c] = await tx.select().from(cancellations).where(eq(cancellations.id, id)).limit(1);
    if (!c || c.bookingId !== b.id) fail('form', 'We could not find that cancellation.');
    if (c!.status === 'requested') fail('form', 'Approve the cancellation first.');
    if (c!.status !== 'approved') fail('form', STATUS_DONE[c!.status]);
    await tx.update(cancellations).set({ status: 'refunded', refundUtr: utr, refundNote: note, refundedBy: actor.id, refundedAt: now }).where(eq(cancellations.id, c!.id));
    await tx.insert(bookingEvents).values({
      bookingId: b.id,
      kind: 'refunded',
      text: `Refund of ${formatRupees(c!.refundPaise)} paid${utr ? `, UPI reference ${utr}` : ''}`,
      byUser: actor.id,
      createdAt: now,
    });
    await logActivity(actor.id, 'record_refund', 'booking', b.id, { code: b.code, busCode: trip.busCode, refundPaise: c!.refundPaise, withUtr: Boolean(utr) }, tx);
  });
}

/* ---------- reads ---------- */

export type CancellationRow = {
  id: number;
  bookingId: number;
  code: string;
  token: string;
  status: CancellationStatus;
  bookingStatus: string;
  percent: number;
  quotedPaise: number;
  refundPaise: number;
  totalPaise: number;
  hoursBefore: number;
  reason: string | null;
  requestedAt: Date;
  requestedBy: { name: string; role: Role };
  passenger: string | null;
  phone: string;
  routeName: string;
  busCode: string;
  boardCity: string;
  dropCity: string;
  boardAt: Date;
  conductorId: number | null;
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionNote: string | null;
  refundUtr: string | null;
  refundedAt: Date | null;
  refundedBy: string | null;
};

/** Who sees which cancellations: admin and the team all, a conductor his own trips', others none. */
function scopeOf(viewer: SessionUser): SQL | undefined | null {
  if (viewer?.role === 'admin' || viewer?.role === 'team') return undefined;
  if (viewer?.role === 'conductor') return eq(trips.conductorId, viewer.id);
  return null;
}

const asker = alias(users, 'asker');
const decider = alias(users, 'decider');
const refunder = alias(users, 'refunder');

async function readRows(where: SQL | undefined, limit: number, newestFirst: boolean, database: DbOrTx): Promise<CancellationRow[]> {
  const rows = await database
    .select({
      id: cancellations.id,
      bookingId: cancellations.bookingId,
      code: bookings.code,
      token: bookings.ticketToken,
      status: cancellations.status,
      bookingStatus: bookings.status,
      percent: cancellations.percent,
      quotedPaise: cancellations.quotedPaise,
      refundPaise: cancellations.refundPaise,
      totalPaise: bookings.totalPaise,
      hoursBefore: cancellations.hoursBefore,
      reason: cancellations.reason,
      requestedAt: cancellations.requestedAt,
      askerName: asker.name,
      askerRole: asker.role,
      phone: bookings.contactPhone,
      fromSeq: bookings.fromSeq,
      toSeq: bookings.toSeq,
      routeId: trips.routeId,
      departAt: trips.departAt,
      conductorId: trips.conductorId,
      routeName: routes.name,
      busCode: buses.code,
      decidedAt: cancellations.decidedAt,
      decidedBy: decider.name,
      decisionNote: cancellations.decisionNote,
      refundUtr: cancellations.refundUtr,
      refundedAt: cancellations.refundedAt,
      refundedBy: refunder.name,
    })
    .from(cancellations)
    .innerJoin(bookings, eq(bookings.id, cancellations.bookingId))
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(asker, eq(asker.id, cancellations.requestedBy))
    .leftJoin(decider, eq(decider.id, cancellations.decidedBy))
    .leftJoin(refunder, eq(refunder.id, cancellations.refundedBy))
    .where(where)
    .orderBy(newestFirst ? desc(cancellations.requestedAt) : asc(cancellations.requestedAt), asc(cancellations.id))
    .limit(limit);
  if (rows.length === 0) return [];
  const routeIds = [...new Set(rows.map((r) => r.routeId))];
  const bookingIds = rows.map((r) => r.bookingId);
  const [stopRows, people] = await Promise.all([
    database.select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, minutes: stops.minutesFromStart }).from(stops).where(inArray(stops.routeId, routeIds)),
    database
      .select({ bookingId: bookingPassengers.bookingId, name: bookingPassengers.name })
      .from(bookingPassengers)
      .where(inArray(bookingPassengers.bookingId, bookingIds))
      .orderBy(asc(bookingPassengers.sort), asc(bookingPassengers.id)),
  ]);
  const stopOf = (routeId: number, seq: number) => stopRows.find((s) => s.routeId === routeId && s.seq === seq);
  return rows.map((r) => {
    const from = stopOf(r.routeId, r.fromSeq);
    const names = people.filter((p) => p.bookingId === r.bookingId).map((p) => p.name);
    return {
      id: r.id,
      bookingId: r.bookingId,
      code: r.code,
      token: r.token,
      status: r.status,
      bookingStatus: r.bookingStatus,
      percent: r.percent,
      quotedPaise: r.quotedPaise,
      refundPaise: r.refundPaise,
      totalPaise: r.totalPaise,
      hoursBefore: r.hoursBefore,
      reason: r.reason,
      requestedAt: r.requestedAt,
      requestedBy: { name: r.askerName, role: r.askerRole },
      passenger: names.length ? (names.length > 1 ? `${names[0]} and ${names.length - 1} more` : names[0]) : null,
      phone: r.phone,
      routeName: r.routeName,
      busCode: r.busCode,
      boardCity: from?.city ?? `Stop ${r.fromSeq + 1}`,
      dropCity: stopOf(r.routeId, r.toSeq)?.city ?? `Stop ${r.toSeq + 1}`,
      boardAt: new Date(r.departAt.getTime() + (from?.minutes ?? 0) * MIN),
      conductorId: r.conductorId,
      decidedAt: r.decidedAt,
      decidedBy: r.decidedBy,
      decisionNote: r.decisionNote,
      refundUtr: r.refundUtr,
      refundedAt: r.refundedAt,
      refundedBy: r.refundedBy,
    };
  });
}

/**
 * The cancellations queue. With a status: those only (200 newest). Without: every open one
 * (requested, then approved waiting for the refund, oldest first) and the 50 latest closed.
 */
export async function listCancellations(
  filter: { status?: CancellationStatus },
  viewer: SessionUser,
  database: DbOrTx = appDb,
): Promise<CancellationRow[]> {
  const scope = scopeOf(viewer);
  if (scope === null) return [];
  if (filter?.status) return readRows(and(eq(cancellations.status, filter.status), scope), 200, filter.status !== 'requested', database);
  const [open, closed] = await Promise.all([
    readRows(and(inArray(cancellations.status, ['requested', 'approved']), scope), 300, false, database),
    readRows(and(inArray(cancellations.status, ['declined', 'refunded']), scope), 50, true, database),
  ]);
  return [...open, ...closed];
}

/** For the nav badge: admin and team, requested plus approved not yet refunded; a conductor, his trips' requested. */
export async function cancellationsWaitingCount(viewer: SessionUser, database: DbOrTx = appDb): Promise<number> {
  const scope = scopeOf(viewer);
  if (scope === null) return 0;
  const statuses: CancellationStatus[] = viewer.role === 'conductor' ? ['requested'] : ['requested', 'approved'];
  const q = database.select({ n: count() }).from(cancellations);
  const [r] =
    viewer.role === 'conductor'
      ? await q
          .innerJoin(bookings, eq(bookings.id, cancellations.bookingId))
          .innerJoin(trips, eq(trips.id, bookings.tripId))
          .where(and(inArray(cancellations.status, statuses), scope))
      : await q.where(inArray(cancellations.status, statuses));
  return Number(r?.n ?? 0);
}

/** A booking's cancellation, for the ticket page's stamp and refund line. */
export async function bookingCancellation(
  bookingId: number,
  database: DbOrTx = appDb,
): Promise<{ id: number; status: CancellationStatus; percent: number; refundPaise: number; refundedAt: Date | null; decisionNote: string | null; requestedAt: Date } | null> {
  if (!isId(bookingId)) return null;
  const c = await cancellationOf(bookingId, database);
  return c ? { id: c.id, status: c.status, percent: c.percent, refundPaise: c.refundPaise, refundedAt: c.refundedAt, decisionNote: c.decisionNote, requestedAt: c.requestedAt } : null;
}

/** The ticket page's cancel box: the booking behind a ticket link, whether this viewer may ask, and where it stands. */
export async function ticketCancellation(token: string, viewer: SessionUser | null, now: Date = new Date(), database: DbOrTx = appDb) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(token)) return null;
  const [row] = await database
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(and(eq(bookings.ticketToken, token), inArray(bookings.status, ['confirmed', 'cancelled'])))
    .limit(1);
  if (!row) return null;
  const cancellation = await bookingCancellation(row.id, database);
  let preview: CancelPreview | null = null;
  if (viewer && row.status === 'confirmed' && (!cancellation || cancellation.status === 'declined')) {
    try {
      preview = await cancellationPreview(row.id, viewer, now, database);
    } catch {
      preview = null; // not theirs to cancel: the box only shows where it stands
    }
  }
  return { bookingId: row.id, status: row.status, cancellation, preview };
}

export type MyCancellable = {
  bookingId: number;
  code: string;
  token: string;
  fromCity: string;
  toCity: string;
  boardAt: Date;
  totalPaise: number;
  cancellation: { status: CancellationStatus; refundPaise: number; percent: number; decisionNote: string | null } | null;
  preview: { percent: number; refundPaise: number; hoursBefore: number };
};

/** A customer's tickets still ahead (or cancelled in the last 30 days), for the My trips cancel list. Three queries. */
export async function myCancellable(customerId: number, now: Date = new Date(), database: DbOrTx = appDb): Promise<MyCancellable[]> {
  if (!isId(customerId)) return [];
  const since = new Date(now.getTime() - 30 * 24 * 60 * MIN);
  const rows = await database
    .select({
      id: bookings.id,
      code: bookings.code,
      token: bookings.ticketToken,
      status: bookings.status,
      fromSeq: bookings.fromSeq,
      toSeq: bookings.toSeq,
      totalPaise: bookings.totalPaise,
      routeId: trips.routeId,
      departAt: trips.departAt,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .where(
      and(
        eq(bookings.customerId, customerId),
        or(and(eq(bookings.status, 'confirmed'), gt(trips.departAt, new Date(now.getTime() - 24 * 60 * MIN)), sql`${trips.status} <> 'cancelled'`), and(eq(bookings.status, 'cancelled'), gt(trips.departAt, since))),
      ),
    )
    .orderBy(asc(trips.departAt))
    .limit(30);
  if (rows.length === 0) return [];
  const [stopRows, cs, rules] = await Promise.all([
    database
      .select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, minutes: stops.minutesFromStart })
      .from(stops)
      .where(inArray(stops.routeId, [...new Set(rows.map((r) => r.routeId))])),
    database.select().from(cancellations).where(inArray(cancellations.bookingId, rows.map((r) => r.id))),
    getSettings(database),
  ]);
  const stopOf = (routeId: number, seq: number) => stopRows.find((s) => s.routeId === routeId && s.seq === seq);
  return rows
    .map((r) => {
      const from = stopOf(r.routeId, r.fromSeq);
      const boardAt = new Date(r.departAt.getTime() + (from?.minutes ?? 0) * MIN);
      const c = cs.find((x) => x.bookingId === r.id) ?? null;
      return {
        bookingId: r.id,
        code: r.code,
        token: r.token,
        fromCity: from?.city ?? `Stop ${r.fromSeq + 1}`,
        toCity: stopOf(r.routeId, r.toSeq)?.city ?? `Stop ${r.toSeq + 1}`,
        boardAt,
        totalPaise: r.totalPaise,
        cancellation: c ? { status: c.status, refundPaise: c.refundPaise, percent: c.percent, decisionNote: c.decisionNote } : null,
        preview: refundFor(r.totalPaise, boardAt, now, rules.cancellationTiers),
        _status: r.status,
      };
    })
    .filter((r) => r.cancellation !== null || (r._status === 'confirmed' && r.boardAt.getTime() > now.getTime()))
    .map(({ _status, ...r }) => r);
}

/** The admin dashboard card: cancellations approved in the last 7 days and refunds paid in them. */
export async function cancellationsWeek(now: Date, database: DbOrTx = appDb): Promise<{ week: number; refundsPaise: number }> {
  const start = new Date(now.getTime() - 7 * 24 * 60 * MIN);
  const [[a], [r]] = await Promise.all([
    database
      .select({ n: count() })
      .from(cancellations)
      .where(and(inArray(cancellations.status, ['approved', 'refunded']), sql`${cancellations.decidedAt} >= ${start}`)),
    database
      .select({ paise: sql<string>`coalesce(sum(${cancellations.refundPaise}), 0)` })
      .from(cancellations)
      .where(and(eq(cancellations.status, 'refunded'), sql`${cancellations.refundedAt} >= ${start}`)),
  ]);
  return { week: Number(a?.n ?? 0), refundsPaise: Number(r?.paise ?? 0) };
}

/** One booking's cancellation as the queue shows it, for the booking page (null when none, or not the viewer's to see). */
export async function cancellationForBooking(bookingId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<CancellationRow | null> {
  const scope = scopeOf(viewer);
  if (scope === null || !isId(bookingId)) return null;
  const [row] = await readRows(and(eq(cancellations.bookingId, bookingId), scope), 1, false, database);
  return row ?? null;
}
