// Server only: the customer side's reads (step: customer UX). Nothing here writes.
import { and, asc, desc, eq, inArray, isNotNull, max, ne } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookings, chatMessages, chatThreads, enquiries, payRequests, routes, stops, trips, users } from '@/lib/db/schema';
import { firstName, stageOf, type Handler, type RoutingPreview, type Stage } from '@/lib/domain/customer-stage';
import { isUrgent } from '@/lib/domain/queue';
import { seatsLeft } from '@/lib/domain/search-filters';
import type { SessionUser } from '@/lib/roles';
import { agentsForCities } from '@/lib/server/agents';
import { myTickets, type MyTicket } from '@/lib/server/dashboards';
import { unreadByThread } from '@/lib/server/chat';
import { getMyEnquiry, listMyEnquiries, type MyEnquiry, type MyEnquiryCard } from '@/lib/server/enquiries';
import { searchTrips } from '@/lib/server/search';
import { getSettings } from '@/lib/server/settings';

/* The reads behind the customer's pages: every bus on a day (Book), who will contact them before they
   send (the enquiry step), where each enquiry stands in their words (Enquiries) and their chats. The
   enquiry and chat rules themselves live in lib/server/enquiries.ts and chat.ts; these only read. */

const MIN = 60_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

/* ---------- Book: the day's buses ---------- */

export type DayBus = {
  tripId: number;
  fromSeq: number;
  toSeq: number;
  fromCity: string;
  toCity: string;
  fromPoint: string;
  toPoint: string;
  /** At the first stop and the last (UTC instants). */
  departAt: Date;
  arriveAt: Date;
  durationMin: number;
  busName: string;
  typeLine: string;
  isAc: boolean;
  /** Free for the whole route. */
  seatsLeft: number;
  /** Free for only part of the way (the conductor decides). */
  partly: number;
  fareFromPaise: number | null;
};

export type RouteEnds = { routeId: number; name: string; fromCity: string; toCity: string };

/** Each route's first and last stop, for routes in use or with trips still to run. A to Z by name. */
export async function routeEnds(database: DbOrTx = appDb): Promise<RouteEnds[]> {
  const rows = await database
    .select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, name: routes.name, isActive: routes.isActive })
    .from(stops)
    .innerJoin(routes, eq(routes.id, stops.routeId))
    .orderBy(asc(stops.routeId), asc(stops.seq));
  const out = new Map<number, RouteEnds & { isActive: boolean }>();
  for (const r of rows) {
    const have = out.get(r.routeId);
    if (!have) out.set(r.routeId, { routeId: r.routeId, name: r.name, fromCity: r.city, toCity: r.city, isActive: Boolean(r.isActive) });
    else have.toCity = r.city;
  }
  return [...out.values()]
    .filter((r) => r.isActive && r.fromCity.toLowerCase() !== r.toCity.toLowerCase())
    .map(({ isActive: _i, ...r }) => r)
    .sort((a, b) => a.name.localeCompare(b.name, 'en-IN'));
}

/**
 * Every bus on one India date, end to end of its route, soonest first: what the search would list for
 * each route's first and last city. Departed, cancelled and off-sale days come back empty, the same as
 * the search. One search per route pair; trips met twice (two routes, same ends) are listed once.
 */
export async function busesOnDate(istDate: string, now: Date = new Date(), database: DbOrTx = appDb): Promise<DayBus[]> {
  const ends = await routeEnds(database);
  const pairs = new Map<string, RouteEnds>();
  for (const r of ends) pairs.set(`${r.fromCity.toLowerCase()}|${r.toCity.toLowerCase()}`, r);
  const lists = await Promise.all([...pairs.values()].map((r) => searchTrips({ from: r.fromCity, to: r.toCity, istDate }, now, database).then((list) => ({ r, list }))));
  const seen = new Set<number>();
  const out: DayBus[] = [];
  for (const { r, list } of lists) {
    for (const t of list) {
      if (seen.has(t.tripId)) continue;
      seen.add(t.tripId);
      out.push({
        tripId: t.tripId,
        fromSeq: t.fromSeq,
        toSeq: t.toSeq,
        fromCity: r.fromCity,
        toCity: r.toCity,
        fromPoint: t.fromPoint,
        toPoint: t.toPoint,
        departAt: t.departAt,
        arriveAt: t.arriveAt,
        durationMin: t.durationMin,
        busName: t.bus.name,
        typeLine: t.bus.typeLine,
        isAc: t.bus.isAc,
        seatsLeft: seatsLeft(t),
        partly: t.free.partly,
        fareFromPaise: t.fareFrom,
      });
    }
  }
  return out.sort((a, b) => a.departAt.getTime() - b.departAt.getTime() || a.tripId - b.tripId);
}

/** The seat map's address for a listed bus. */
export function dayBusHref(b: Pick<DayBus, 'tripId' | 'fromSeq' | 'toSeq'>): string {
  return `/trip/${b.tripId}?from=${b.fromSeq}&to=${b.toSeq}`;
}

/* ---------- the enquiry step: who will contact them ---------- */

/**
 * Who picks up an enquiry for this part of this trip, said before it is sent, by the same rule as
 * routingFor (lib/server/enquiry-queue.ts): an active agent of the boarding city, else of the drop
 * city, has the claim window (shorter when boarding today or tomorrow); with neither, the team.
 */
export async function routingPreview(tripId: number, fromSeq: number, toSeq: number, now: Date = new Date(), database: DbOrTx = appDb): Promise<RoutingPreview> {
  if (!isId(tripId)) return { kind: 'team' };
  const [t] = await database.select({ routeId: trips.routeId, departAt: trips.departAt }).from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!t) return { kind: 'team' };
  const ends = await database
    .select({ seq: stops.seq, city: stops.city, minutes: stops.minutesFromStart })
    .from(stops)
    .where(and(eq(stops.routeId, t.routeId), inArray(stops.seq, [fromSeq, toSeq])));
  const from = ends.find((s) => s.seq === fromSeq);
  const to = ends.find((s) => s.seq === toSeq);
  let city: string | null = null;
  for (const stop of [from, to]) {
    if (stop && (await agentsForCities([stop.city], database)).length > 0) {
      city = stop.city;
      break;
    }
  }
  if (!city) return { kind: 'team' };
  const s = await getSettings(database);
  const boardAt = new Date(t.departAt.getTime() + (from?.minutes ?? 0) * MIN);
  return { kind: 'agent', city, minutes: isUrgent(boardAt, now) ? s.enquiryClaimMinutesSoon : s.enquiryClaimMinutes };
}

/* ---------- Enquiries: where each one stands ---------- */

export type Tracking = {
  stage: Stage;
  handler: Handler | null;
  /** Still with the agents: the city whose agents have it, and when it falls to the team. */
  agentCity: string | null;
  teamAt: Date | null;
  route: 'agents' | 'team';
  threadId: number | null;
  unread: number;
  contactedAt: Date | null;
  /** An open UPI pay request for the held seats. */
  pay: { code: string; amountPaise: number; askedAt: Date; until: Date } | null;
};

export type TrackedEnquiry = MyEnquiryCard & Tracking;

type Facts = Omit<Tracking, 'stage' | 'unread'>;

/** Who handles each enquiry, its chat thread, when they were first written to, and any open pay request. */
async function trackFacts(cards: MyEnquiryCard[], now: Date, database: DbOrTx): Promise<Map<number, Facts>> {
  const ids = cards.map((c) => c.id);
  const out = new Map<number, Facts>();
  if (ids.length === 0) return out;
  const [rows, threads, pays] = await Promise.all([
    database
      .select({ id: enquiries.id, customerId: enquiries.customerId, route: enquiries.route, teamAt: enquiries.teamAt, claimerName: users.name, claimerRole: users.role })
      .from(enquiries)
      .leftJoin(users, eq(users.id, enquiries.claimedBy))
      .where(inArray(enquiries.id, ids)),
    database.select({ id: chatThreads.id, enquiryId: chatThreads.enquiryId }).from(chatThreads).where(and(inArray(chatThreads.enquiryId, ids), eq(chatThreads.kind, 'customer'))),
    database
      .select({ enquiryId: bookings.enquiryId, code: payRequests.code, amountPaise: payRequests.amountPaise, askedAt: payRequests.createdAt, expiresAt: payRequests.expiresAt, holdEnd: bookings.holdExpiresAt })
      .from(payRequests)
      .innerJoin(bookings, eq(bookings.id, payRequests.bookingId))
      .where(and(inArray(bookings.enquiryId, ids), eq(bookings.status, 'held'), eq(payRequests.status, 'open')))
      .orderBy(desc(payRequests.id)),
  ]);
  const threadOf = new Map(threads.map((t) => [t.enquiryId, t.id]));
  const customerOf = new Map(rows.map((r) => [r.id, r.customerId]));
  // the first message to the customer from a person (not the customer, not a system line), per thread
  const threadIds = threads.map((t) => t.id);
  const firstReply = threadIds.length
    ? await database
        .select({ threadId: chatMessages.threadId, authorId: chatMessages.authorId, at: chatMessages.createdAt })
        .from(chatMessages)
        .where(and(inArray(chatMessages.threadId, threadIds), isNotNull(chatMessages.authorId), ne(chatMessages.kind, 'system')))
        .orderBy(asc(chatMessages.id))
    : [];
  const contacted = new Map<number, Date>();
  const enquiryOfThread = new Map(threads.map((t) => [t.id, t.enquiryId]));
  for (const m of firstReply) {
    const enquiryId = enquiryOfThread.get(m.threadId)!;
    if (m.authorId !== customerOf.get(enquiryId) && !contacted.has(enquiryId)) contacted.set(enquiryId, m.at);
  }
  const payOf = new Map<number, Tracking['pay']>();
  for (const p of pays) {
    if (p.enquiryId === null || payOf.has(p.enquiryId)) continue;
    const until = p.holdEnd ?? p.expiresAt;
    if (until.getTime() > now.getTime()) payOf.set(p.enquiryId, { code: p.code, amountPaise: p.amountPaise, askedAt: p.askedAt, until });
  }
  const card = new Map(cards.map((c) => [c.id, c]));
  // the cities with agents, asked once each, for enquiries still waiting in the agents' window
  const agentCityCache = new Map<string, boolean>();
  const hasAgents = async (city: string) => {
    const key = city.toLowerCase();
    if (!agentCityCache.has(key)) agentCityCache.set(key, (await agentsForCities([city], database)).length > 0);
    return agentCityCache.get(key)!;
  };
  for (const r of rows) {
    const c = card.get(r.id)!;
    const handler: Handler | null =
      r.claimerRole === 'agent' ? { kind: 'agent', firstName: firstName(r.claimerName) ?? 'An agent' } : r.claimerRole === 'team' || r.claimerRole === 'admin' ? { kind: 'team', firstName: firstName(r.claimerName) } : null;
    let agentCity: string | null = null;
    if (!handler && r.route === 'agents' && c.status === 'sent' && r.teamAt.getTime() > now.getTime()) {
      agentCity = (await hasAgents(c.fromCity)) ? c.fromCity : (await hasAgents(c.toCity)) ? c.toCity : null;
    }
    out.set(r.id, {
      handler,
      agentCity,
      teamAt: r.teamAt,
      route: r.route,
      threadId: threadOf.get(r.id) ?? null,
      contactedAt: contacted.get(r.id) ?? null,
      pay: payOf.get(r.id) ?? null,
    });
  }
  return out;
}

function withStage(c: MyEnquiryCard, f: Facts | undefined, unread: Map<number, number>): TrackedEnquiry {
  const found: Facts = f ?? { handler: null, agentCity: null, teamAt: null, route: 'agents', threadId: null, contactedAt: null, pay: null };
  // a pay request matters only while the seats are held and unpaid: once a payment is sent in, it is being checked
  const facts: Facts = c.status === 'seats_held' ? found : { ...found, pay: null };
  // a trip Bus Radio cancelled closes the enquiry for the customer, whatever its own status
  const stage = c.tripStatus === 'cancelled' && c.status !== 'ticketed' ? 'cancelled' : stageOf(c.status, { contacted: facts.contactedAt !== null, payAsked: facts.pay !== null });
  return { ...c, ...facts, stage, unread: facts.threadId ? (unread.get(facts.threadId) ?? 0) : 0 };
}

/** A customer's enquiries, newest first, each with where it stands in their words. */
export async function trackEnquiries(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<TrackedEnquiry[]> {
  if (viewer?.role !== 'customer' || !isId(viewer.id)) return [];
  const cards = await listMyEnquiries(viewer.id, database);
  const [facts, unread] = await Promise.all([trackFacts(cards, now, database), unreadByThread(viewer, database, now)]);
  return cards.map((c) => withStage(c, facts.get(c.id), unread));
}

/** One of the customer's own enquiries with its events and where it stands; null for anyone else's. */
export async function trackEnquiry(id: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<(MyEnquiry & Tracking) | null> {
  if (viewer?.role !== 'customer') return null;
  const e = await getMyEnquiry(id, viewer.id, database);
  if (!e) return null;
  const [facts, unread] = await Promise.all([trackFacts([e], now, database), unreadByThread(viewer, database, now)]);
  return { ...e, ...withStage(e, facts.get(e.id), unread) };
}

/** Open: still to travel and neither closed nor ticketed. */
export function isOpenEnquiry(e: Pick<TrackedEnquiry, 'stage' | 'boardAt'>, now: Date): boolean {
  return e.stage !== 'cancelled' && e.stage !== 'expired' && e.stage !== 'ticketed' && e.boardAt.getTime() > now.getTime();
}

/* ---------- Chats ---------- */

export type CustomerThread = {
  enquiryId: number;
  threadId: number | null;
  fromCity: string;
  toCity: string;
  boardAt: Date;
  stage: Stage;
  handler: Handler | null;
  route: 'agents' | 'team';
  last: { at: Date; text: string; mine: boolean } | null;
  unread: number;
};

const previewOf = (kind: string, body: string | null) =>
  kind === 'image' ? 'Payment screenshot' : kind === 'pay' ? 'UPI payment request' : (body ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);

/**
 * The customer's chats, one per enquiry (every enquiry has one, even before the first message):
 * the latest message, its time and the unread count. Threads with messages first, newest first;
 * then the rest, newest enquiry first. Only the customer's own.
 */
export async function customerThreads(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<CustomerThread[]> {
  const list = await trackEnquiries(viewer, now, database);
  const threadIds = list.map((e) => e.threadId).filter(isId);
  const lastIds = threadIds.length
    ? await database.select({ threadId: chatMessages.threadId, id: max(chatMessages.id) }).from(chatMessages).where(inArray(chatMessages.threadId, threadIds)).groupBy(chatMessages.threadId)
    : [];
  const ids = lastIds.map((r) => Number(r.id)).filter(isId);
  const lasts = ids.length
    ? await database
        .select({ threadId: chatMessages.threadId, at: chatMessages.createdAt, kind: chatMessages.kind, body: chatMessages.body, authorId: chatMessages.authorId })
        .from(chatMessages)
        .where(inArray(chatMessages.id, ids))
    : [];
  const lastOf = new Map(lasts.map((m) => [m.threadId, m]));
  const threads: CustomerThread[] = list.map((e) => {
    const m = e.threadId ? lastOf.get(e.threadId) : undefined;
    return {
      enquiryId: e.id,
      threadId: e.threadId,
      fromCity: e.fromCity,
      toCity: e.toCity,
      boardAt: e.boardAt,
      stage: e.stage,
      handler: e.handler,
      route: e.route,
      last: m ? { at: m.at, text: previewOf(m.kind, m.body), mine: m.authorId === viewer.id } : null,
      unread: e.unread,
    };
  });
  const created = new Map(list.map((e) => [e.id, e.createdAt.getTime()]));
  return threads.sort((a, b) => {
    if (a.last && b.last) return b.last.at.getTime() - a.last.at.getTime();
    if (a.last || b.last) return a.last ? -1 : 1;
    return (created.get(b.enquiryId) ?? 0) - (created.get(a.enquiryId) ?? 0);
  });
}

/* ---------- the next trip, for Book and Account ---------- */

export type CustomerNext = { kind: 'ticket'; ticket: MyTicket } | { kind: 'enquiry'; enquiry: TrackedEnquiry } | null;

/** A ticket still to travel on (confirmed, its trip running, not yet at the drop stop). */
export function isTicketAhead(t: MyTicket, now: Date): boolean {
  return t.status === 'confirmed' && t.tripStatus !== 'cancelled' && t.dropAt.getTime() > now.getTime();
}

/**
 * The customer's tickets and tracked enquiries, and the next journey among them: the soonest ticket
 * still to travel, else the soonest open enquiry. An enquiry that became a ticket shows as the ticket.
 */
export async function customerOverview(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<{ tickets: MyTicket[]; enquiries: TrackedEnquiry[]; next: CustomerNext }> {
  if (viewer?.role !== 'customer') return { tickets: [], enquiries: [], next: null };
  const [tickets, enquiryList] = await Promise.all([myTickets(viewer.id, database), trackEnquiries(viewer, now, database)]);
  const ticketed = new Set(tickets.map((t) => t.enquiryId).filter(isId));
  const ahead = tickets.filter((t) => isTicketAhead(t, now)).sort((a, b) => a.boardAt.getTime() - b.boardAt.getTime());
  const open = enquiryList.filter((e) => !ticketed.has(e.id) && isOpenEnquiry(e, now)).sort((a, b) => a.boardAt.getTime() - b.boardAt.getTime());
  const next: CustomerNext = ahead[0] ? { kind: 'ticket', ticket: ahead[0] } : open[0] ? { kind: 'enquiry', enquiry: open[0] } : null;
  return { tickets, enquiries: enquiryList, next };
}
