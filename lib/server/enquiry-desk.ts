import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookings, buses, enquiries, enquiryEvents, routes, stops, trips, users, type EnquiryPassenger, type EnquirySeat, type EnquiryStatus } from '@/lib/db/schema';
import { formatTimeAgo, istDateKey } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { OPEN_ENQUIRY } from '@/lib/server/enquiry-close';
import { onConfirmed } from '@/lib/server/holds';
import { ticketPath } from '@/lib/server/tickets';

/* The ticket team's side of enquiries (step 5; agents and routing come in step 6). The queue lists
   every open enquiry, urgent first; someone claims one ("picked up"), opens the trip desk with it
   filled in, holds the seats, takes the payment and issues the ticket. Each step moves the customer's
   timeline on My trips: claimed, seats held, ticketed, or back to picked up when a hold goes.

   Lock order: claiming locks the enquiry row alone (it writes nothing else). Holding and confirming
   go through holds.ts: bus, route, people, trip, then the enquiry, then the booking. */

const MIN = 60_000;
const DAY_MS = 86_400_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const parseJson = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const isDesk = (viewer: SessionUser | null | undefined) => viewer?.role === 'admin' || viewer?.role === 'team';

export class EnquiryDeskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnquiryDeskError';
  }
}

export type QueueItem = {
  id: number;
  status: EnquiryStatus;
  tripId: number;
  /** When the bus is at the customer's boarding stop (UTC instant). */
  boardAt: Date;
  fromCity: string;
  toCity: string;
  seats: string[];
  passengers: number;
  customerName: string;
  phone: string;
  createdAt: Date;
  /** Boarding today or tomorrow, India time. */
  urgent: boolean;
  claimedBy: { id: number; name: string } | null;
  /** The enquiry's live booking (held or ticketed), if any. */
  bookingId: number | null;
};

const customer = alias(users, 'enquiry_customer');
const claimer = alias(users, 'enquiry_claimer');
const fromStop = alias(stops, 'from_stop');
const toStop = alias(stops, 'to_stop');

/** Boarding today or tomorrow in India: the team answers these first. */
export function isUrgent(boardAt: Date, now: Date): boolean {
  const day = istDateKey(boardAt);
  return day === istDateKey(now) || day === istDateKey(new Date(now.getTime() + DAY_MS));
}

/** The live booking (held, or confirmed) of each of these enquiries, newest first. */
async function liveBookings(ids: number[], database: DbOrTx) {
  if (ids.length === 0) return new Map<number, { id: number; code: string; status: string; holdExpiresAt: Date | null; ticketToken: string }>();
  const rows = await database
    .select({ id: bookings.id, enquiryId: bookings.enquiryId, code: bookings.code, status: bookings.status, holdExpiresAt: bookings.holdExpiresAt, ticketToken: bookings.ticketToken })
    .from(bookings)
    .where(and(inArray(bookings.enquiryId, ids), inArray(bookings.status, ['held', 'confirmed'])))
    .orderBy(desc(bookings.id));
  const out = new Map<number, { id: number; code: string; status: string; holdExpiresAt: Date | null; ticketToken: string }>();
  for (const r of rows) if (r.enquiryId !== null && !out.has(r.enquiryId)) out.set(r.enquiryId, r);
  return out;
}

/**
 * Every open enquiry whose bus has not yet reached the customer's boarding stop, for admin and the
 * ticket team: urgent ones first (boarding today or tomorrow), then by boarding time. Anyone else: [].
 */
export async function listQueue(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<QueueItem[]> {
  if (!isDesk(viewer)) return [];
  const rows = await database
    .select({
      id: enquiries.id,
      status: enquiries.status,
      tripId: enquiries.tripId,
      seats: enquiries.seats,
      passengers: enquiries.passengers,
      phone: enquiries.contactPhone,
      createdAt: enquiries.createdAt,
      departAt: trips.departAt,
      fromCity: fromStop.city,
      fromMinutes: fromStop.minutesFromStart,
      toCity: toStop.city,
      customerName: customer.name,
      claimerId: claimer.id,
      claimerName: claimer.name,
    })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
    .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
    .innerJoin(customer, eq(customer.id, enquiries.customerId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .where(inArray(enquiries.status, [...OPEN_ENQUIRY]))
    .orderBy(asc(trips.departAt), asc(enquiries.id))
    .limit(500);
  const live = await liveBookings(
    rows.map((r) => r.id),
    database,
  );
  const items: QueueItem[] = [];
  for (const r of rows) {
    const boardAt = new Date(r.departAt.getTime() + r.fromMinutes * MIN);
    if (boardAt.getTime() <= now.getTime()) continue;
    items.push({
      id: r.id,
      status: r.status,
      tripId: r.tripId,
      boardAt,
      fromCity: r.fromCity,
      toCity: r.toCity,
      seats: parseJson<EnquirySeat[]>(r.seats).map((s) => s.label),
      passengers: parseJson<EnquiryPassenger[]>(r.passengers).length,
      customerName: r.customerName,
      phone: r.phone,
      createdAt: r.createdAt,
      urgent: isUrgent(boardAt, now),
      claimedBy: r.claimerId !== null && r.claimerName !== null ? { id: r.claimerId, name: r.claimerName } : null,
      bookingId: live.get(r.id)?.id ?? null,
    });
  }
  return items.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.boardAt.getTime() - b.boardAt.getTime() || a.id - b.id);
}

/**
 * "Claim": the enquiry is this person's to work on. A second person is told who has it and since
 * when ("Asha picked this up 2 min ago"); claiming one's own again changes nothing.
 */
export async function claimEnquiry(id: number, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  if (!isDesk(actor)) throw new EnquiryDeskError('Only the admin and the ticket team pick up enquiries.');
  if (!isId(id)) throw new EnquiryDeskError('We could not find that enquiry.');
  await database.transaction(async (tx) => {
    const [e] = await tx.select({ status: enquiries.status, claimedBy: enquiries.claimedBy }).from(enquiries).where(eq(enquiries.id, id)).for('update');
    if (!e) throw new EnquiryDeskError('We could not find that enquiry.');
    if (!OPEN_ENQUIRY.includes(e.status)) throw new EnquiryDeskError('This enquiry is closed.');
    if (e.claimedBy === actor.id) return;
    if (e.claimedBy !== null) {
      const [who] = await tx.select({ name: users.name }).from(users).where(eq(users.id, e.claimedBy)).limit(1);
      const [when] = await tx
        .select({ at: enquiryEvents.createdAt })
        .from(enquiryEvents)
        .where(and(eq(enquiryEvents.enquiryId, id), eq(enquiryEvents.kind, 'claimed')))
        .orderBy(desc(enquiryEvents.createdAt), desc(enquiryEvents.id))
        .limit(1);
      throw new EnquiryDeskError(`${who?.name ?? 'Someone'} picked this up${when ? ` ${formatTimeAgo(when.at, now)}` : ''}.`);
    }
    await tx
      .update(enquiries)
      .set({ claimedBy: actor.id, ...(e.status === 'sent' ? { status: 'claimed' as const } : {}) })
      .where(eq(enquiries.id, id));
    await tx.insert(enquiryEvents).values({ enquiryId: id, kind: 'claimed', text: null, byUser: actor.id, createdAt: now });
    await logActivity(actor.id, 'claim_enquiry', 'enquiry', id, { from: e.status }, tx);
  });
}

/** What the trip desk starts with for an enquiry: its trip and part, seats, passengers and contact. All editable there. */
export type DeskPrefill = {
  enquiryId: number;
  tripId: number;
  fromSeq: number;
  toSeq: number;
  seats: string[];
  passengers: EnquiryPassenger[];
  phone: string;
  email: string | null;
  agentId: number | null;
};

/**
 * The desk prefill for an enquiry that is picked up and waiting for seats: only for whoever picked it
 * up, or an admin, or (an agent's, from "Agent asks") the trip's conductor, with the agent as "Referred
 * by". Anything else (someone else's, not picked up, seats already held, closed): null.
 */
export async function enquiryForDesk(id: number, actor: SessionUser, database: DbOrTx = appDb): Promise<DeskPrefill | null> {
  if (!isDesk(actor) && actor?.role !== 'conductor') return null;
  if (!isId(id)) return null;
  const [r] = await database
    .select({ e: enquiries, claimerRole: claimer.role, conductorId: trips.conductorId })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .where(eq(enquiries.id, id))
    .limit(1);
  if (!r || r.e.status !== 'claimed') return null;
  const e = r.e;
  // "Agent asks": an agent picked it up and the trip's conductor holds the seats, the agent referring
  const forAgent = r.claimerRole === 'agent';
  if (actor.role === 'conductor') {
    if (!forAgent || r.conductorId !== actor.id) return null;
  } else if (e.claimedBy !== actor.id && actor.role !== 'admin') return null;
  return {
    enquiryId: e.id,
    tripId: e.tripId,
    fromSeq: e.fromSeq,
    toSeq: e.toSeq,
    seats: parseJson<EnquirySeat[]>(e.seats).map((s) => s.label),
    passengers: parseJson<EnquiryPassenger[]>(e.passengers),
    phone: e.contactPhone,
    email: e.email,
    agentId: forAgent ? e.claimedBy : null,
  };
}

export type EnquiryDetail = QueueItem & {
  /** The customer's part of the route, as stop numbers (the desk's ?from=&to=). */
  fromSeq: number;
  toSeq: number;
  fromPoint: string;
  toPoint: string;
  dropAt: Date;
  routeName: string;
  busCode: string;
  seatList: EnquirySeat[];
  passengerList: EnquiryPassenger[];
  email: string | null;
  totalPaise: number;
  surchargePercent: number;
  booking: { id: number; code: string; status: string; holdExpiresAt: Date | null; ticketToken: string } | null;
  events: { kind: string; text: string | null; at: Date; by: string | null }[];
  /** The bus has reached the boarding stop: nothing more can be sold. */
  gone: boolean;
};

/** One enquiry as the team sees it, with its events and live booking; null for anyone but admin and the team. */
export async function getEnquiryForDesk(id: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<EnquiryDetail | null> {
  if (!isDesk(viewer) || !isId(id)) return null;
  const [r] = await database
    .select({
      e: enquiries,
      departAt: trips.departAt,
      routeName: routes.name,
      busCode: buses.code,
      fromCity: fromStop.city,
      fromPoint: fromStop.point,
      fromMinutes: fromStop.minutesFromStart,
      toCity: toStop.city,
      toPoint: toStop.point,
      toMinutes: toStop.minutesFromStart,
      customerName: customer.name,
      claimerId: claimer.id,
      claimerName: claimer.name,
    })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
    .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
    .innerJoin(customer, eq(customer.id, enquiries.customerId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .where(eq(enquiries.id, id))
    .limit(1);
  if (!r) return null;
  const by = alias(users, 'event_by');
  const [live, events] = await Promise.all([
    liveBookings([id], database),
    database
      .select({ kind: enquiryEvents.kind, text: enquiryEvents.text, at: enquiryEvents.createdAt, by: by.name })
      .from(enquiryEvents)
      .leftJoin(by, eq(by.id, enquiryEvents.byUser))
      .where(eq(enquiryEvents.enquiryId, id))
      .orderBy(asc(enquiryEvents.createdAt), asc(enquiryEvents.id)),
  ]);
  const seatList = parseJson<EnquirySeat[]>(r.e.seats);
  const passengerList = parseJson<EnquiryPassenger[]>(r.e.passengers);
  const boardAt = new Date(r.departAt.getTime() + r.fromMinutes * MIN);
  return {
    id: r.e.id,
    status: r.e.status,
    tripId: r.e.tripId,
    boardAt,
    dropAt: new Date(r.departAt.getTime() + r.toMinutes * MIN),
    fromSeq: r.e.fromSeq,
    toSeq: r.e.toSeq,
    fromCity: r.fromCity,
    fromPoint: r.fromPoint,
    toCity: r.toCity,
    toPoint: r.toPoint,
    routeName: r.routeName,
    busCode: r.busCode,
    seats: seatList.map((s) => s.label),
    seatList,
    passengers: passengerList.length,
    passengerList,
    customerName: r.customerName,
    phone: r.e.contactPhone,
    email: r.e.email,
    totalPaise: r.e.totalPaise,
    surchargePercent: r.e.surchargePercent,
    createdAt: r.e.createdAt,
    urgent: isUrgent(boardAt, now),
    claimedBy: r.claimerId !== null && r.claimerName !== null ? { id: r.claimerId, name: r.claimerName } : null,
    bookingId: live.get(id)?.id ?? null,
    booking: live.get(id) ?? null,
    events,
    gone: boardAt.getTime() <= now.getTime(),
  };
}

/** The enquiry's live booking, for My trips: its hold time, or its ticket's path once issued. */
export async function enquiryBookings(ids: number[], database: DbOrTx = appDb): Promise<Map<number, { heldUntil: Date | null; ticketPath: string | null }>> {
  const live = await liveBookings(ids.filter(isId), database);
  const out = new Map<number, { heldUntil: Date | null; ticketPath: string | null }>();
  for (const [id, b] of live) {
    out.set(id, { heldUntil: b.status === 'held' ? b.holdExpiresAt : null, ticketPath: b.status === 'confirmed' ? ticketPath(b.ticketToken) : null });
  }
  return out;
}

/**
 * A booking made from an enquiry is confirmed: the enquiry is ticketed, with an event that carries
 * the ticket's path. Runs inside the confirming transaction (registered on onConfirmed).
 */
export async function ticketEnquiry(bookingId: number, tx: DbOrTx): Promise<void> {
  const [b] = await tx
    .select({ enquiryId: bookings.enquiryId, token: bookings.ticketToken, by: bookings.confirmedBy, at: bookings.confirmedAt })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!b || !isId(b.enquiryId)) return;
  const [e] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, b.enquiryId)).for('update');
  if (!e || !OPEN_ENQUIRY.includes(e.status)) return;
  await tx.update(enquiries).set({ status: 'ticketed' }).where(eq(enquiries.id, b.enquiryId));
  await tx.insert(enquiryEvents).values({ enquiryId: b.enquiryId, kind: 'ticketed', text: ticketPath(b.token), byUser: b.by, createdAt: b.at ?? new Date() });
}

if (!onConfirmed.includes(ticketEnquiry)) onConfirmed.push(ticketEnquiry);
