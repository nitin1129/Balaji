import { and, asc, desc, eq, gt, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookings, buses, enquiries, enquiryEvents, routes, stops, trips, users, type EnquiryPassenger, type EnquirySeat, type EnquiryStatus } from '@/lib/db/schema';
import { inAgentWindow, isUrgent, queueOrder, routeFor, sideOf, teamAt as teamAtFor, type Route } from '@/lib/domain/queue';
import { formatIstTime, formatTimeAgo } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { noticeClaimed } from '@/lib/server/notifications';
import { agentCity, agentsForCities } from '@/lib/server/agents';
import { tripCounts } from '@/lib/server/desk';
import { OPEN_ENQUIRY } from '@/lib/server/enquiry-close';
import { getSettings } from '@/lib/server/settings';

/* Routing-aware enquiries (step 6, spec sections 6 and 8). An enquiry goes first to the active agents
   of its boarding or drop city; the first to claim it owns it. If none claims it by `team_at` it is
   the ticket team's. "Chat with our team", or no agent for either city, sends it straight to the team.
   Admin sees and may claim everything, and can take an agent's claim back into the team queue.

   Lock order: claims lock the enquiry row alone (bus, route, people and trip are never locked here),
   which is the enquiry's place in bus -> route -> people -> trip -> enquiry -> booking. */

const MIN = 60_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const parseJson = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

export class QueueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueueError';
  }
}

export const TEAM_HAS_IT = 'Our team has taken this one.';
const NOT_FOUND = 'We could not find that enquiry.';

export type Handler = { id: number; name: string; role: 'agent' | 'team' | 'admin' };

export type QueueItem = {
  id: number;
  status: EnquiryStatus;
  tripId: number;
  fromSeq: number;
  toSeq: number;
  /** When the bus is at the customer's boarding stop (UTC instant). */
  boardAt: Date;
  fromCity: string;
  toCity: string;
  routeName: string;
  busCode: string;
  seats: string[];
  passengers: number;
  totalPaise: number;
  customerName: string;
  phone: string;
  createdAt: Date;
  /** Boarding today or tomorrow, India time. */
  urgent: boolean;
  route: Route;
  /** When it moved (or moves) to the team queue if no agent claims it. */
  teamAt: Date;
  /** Where it stands now: with the agents (window open), or the team's. */
  side: 'agents' | 'team';
  claimedBy: { id: number; name: string } | null;
  handler: Handler | null;
  claimedAt: Date | null;
  /** The enquiry's live booking (held or ticketed), if any. */
  bookingId: number | null;
};

const customer = alias(users, 'q_customer');
const claimer = alias(users, 'q_claimer');
const fromStop = alias(stops, 'q_from_stop');
const toStop = alias(stops, 'q_to_stop');

async function readItems(where: SQL | undefined, now: Date, database: DbOrTx, limit = 500): Promise<QueueItem[]> {
  const rows = await database
    .select({
      id: enquiries.id,
      status: enquiries.status,
      tripId: enquiries.tripId,
      fromSeq: enquiries.fromSeq,
      toSeq: enquiries.toSeq,
      seats: enquiries.seats,
      passengers: enquiries.passengers,
      totalPaise: enquiries.totalPaise,
      phone: enquiries.contactPhone,
      createdAt: enquiries.createdAt,
      route: enquiries.route,
      teamAt: enquiries.teamAt,
      claimedAt: enquiries.claimedAt,
      departAt: trips.departAt,
      routeName: routes.name,
      busCode: buses.code,
      fromCity: fromStop.city,
      fromMinutes: fromStop.minutesFromStart,
      toCity: toStop.city,
      customerName: customer.name,
      claimerId: claimer.id,
      claimerName: claimer.name,
      claimerRole: claimer.role,
    })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
    .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
    .innerJoin(customer, eq(customer.id, enquiries.customerId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .where(where)
    .orderBy(asc(trips.departAt), asc(enquiries.id))
    .limit(limit);
  const live = await liveBookings(
    rows.map((r) => r.id),
    database,
  );
  const items: QueueItem[] = [];
  for (const r of rows) {
    const boardAt = new Date(r.departAt.getTime() + r.fromMinutes * MIN);
    const claimedById = r.claimerId ?? null;
    const handler: Handler | null =
      r.claimerId !== null && r.claimerName !== null && (r.claimerRole === 'agent' || r.claimerRole === 'team' || r.claimerRole === 'admin')
        ? { id: r.claimerId, name: r.claimerName, role: r.claimerRole }
        : null;
    items.push({
      id: r.id,
      status: r.status,
      tripId: r.tripId,
      fromSeq: r.fromSeq,
      toSeq: r.toSeq,
      boardAt,
      fromCity: r.fromCity,
      toCity: r.toCity,
      routeName: r.routeName,
      busCode: r.busCode,
      seats: parseJson<EnquirySeat[]>(r.seats).map((s) => s.label),
      passengers: parseJson<EnquiryPassenger[]>(r.passengers).length,
      totalPaise: r.totalPaise,
      customerName: r.customerName,
      phone: r.phone,
      createdAt: r.createdAt,
      urgent: isUrgent(boardAt, now),
      route: r.route,
      teamAt: r.teamAt,
      side: sideOf({ route: r.route, teamAt: r.teamAt, claimedBy: claimedById }, now),
      claimedBy: handler ? { id: handler.id, name: handler.name } : null,
      handler,
      claimedAt: r.claimedAt ?? null,
      bookingId: live.get(r.id) ?? null,
    });
  }
  return items;
}

/** The live booking (held or confirmed) of each of these enquiries, newest first. */
async function liveBookings(ids: number[], database: DbOrTx): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (ids.length === 0) return out;
  const rows = await database
    .select({ id: bookings.id, enquiryId: bookings.enquiryId })
    .from(bookings)
    .where(and(inArray(bookings.enquiryId, ids), inArray(bookings.status, ['held', 'confirmed'])))
    .orderBy(desc(bookings.id));
  for (const r of rows) if (r.enquiryId !== null && !out.has(r.enquiryId)) out.set(r.enquiryId, r.id);
  return out;
}

const openOnLiveTrips = (now: Date) => and(inArray(enquiries.status, [...OPEN_ENQUIRY]), eq(trips.status, 'scheduled'), gt(trips.departAt, new Date(now.getTime() - 24 * 60 * MIN)));
const notGone = (now: Date) => (q: QueueItem) => q.boardAt.getTime() > now.getTime();

/**
 * The routing for a new enquiry, inside createEnquiry's transaction: the agents of the boarding or
 * drop city, or the team when there are none or the customer chose "Chat with our team". `teamAt`
 * is now for the team, else now + enquiryClaimMinutes (or ...Soon when boarding today or tomorrow).
 */
export async function routingFor(
  tripId: number,
  fromSeq: number,
  toSeq: number,
  asked: Route,
  now: Date,
  tx: DbOrTx,
): Promise<{ route: Route; teamAt: Date; agentIds: number[] }> {
  const [t] = await tx.select({ routeId: trips.routeId, departAt: trips.departAt }).from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!t) return { route: 'team', teamAt: now, agentIds: [] };
  const ends = await tx
    .select({ seq: stops.seq, city: stops.city, minutes: stops.minutesFromStart })
    .from(stops)
    .where(and(eq(stops.routeId, t.routeId), inArray(stops.seq, [fromSeq, toSeq])));
  const from = ends.find((s) => s.seq === fromSeq);
  const to = ends.find((s) => s.seq === toSeq);
  const agents = asked === 'team' ? [] : await agentsForCities([from?.city ?? '', to?.city ?? ''], tx);
  const route = routeFor(agents.length > 0, asked);
  if (route === 'team') return { route, teamAt: now, agentIds: [] };
  const boardAt = new Date(t.departAt.getTime() + (from?.minutes ?? 0) * MIN);
  const s = await getSettings(tx);
  return { route, teamAt: teamAtFor(now, boardAt, s), agentIds: agents.map((a) => a.id) };
}

/**
 * The queue for admin and the ticket team, urgent first, then by boarding time, then oldest.
 * Admin: every open enquiry, the agents' too (with who has it). Team: the team queue only, that is
 * enquiries no agent has (routed to the team, or the agents' window has passed) and team claims.
 */
export async function listQueue(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<QueueItem[]> {
  if (viewer?.role !== 'admin' && viewer?.role !== 'team') return [];
  const items = (await readItems(openOnLiveTrips(now), now, database)).filter(notGone(now));
  const shown = viewer.role === 'admin' ? items : items.filter((q) => (q.handler ? q.handler.role !== 'agent' : q.side === 'team'));
  return shown.sort(queueOrder);
}

/** One enquiry as admin, the team or an agent may see it; null when they may not. */
export async function getQueueItem(id: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<QueueItem | null> {
  if (!isId(id)) return null;
  const [q] = await readItems(eq(enquiries.id, id), now, database, 1);
  if (!q) return null;
  if (viewer.role === 'admin') return q;
  if (viewer.role === 'team') return q.handler?.role === 'agent' || (q.status === 'sent' && q.side === 'agents' && !q.handler) ? null : q;
  if (viewer.role === 'agent') {
    if (q.handler?.id === viewer.id) return q;
    if (q.handler || q.status !== 'sent' || q.side !== 'agents') return null;
    const city = await agentCity(viewer.id, database);
    return city && [q.fromCity, q.toCity].some((c) => c.toLowerCase() === city.toLowerCase()) ? q : null;
  }
  return null;
}

/**
 * Claim an enquiry: it becomes this person's. Agents only while it is with the agents (before
 * `team_at`) and only for their city; the team once it is in the team queue; admin always. First
 * claim wins under the enquiry row lock; the loser is told who has it ("Our team has taken this one").
 */
export async function claimEnquiry(id: number, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  if (actor?.role !== 'admin' && actor?.role !== 'team' && actor?.role !== 'agent') throw new QueueError('Only agents, the ticket team and the admin pick up enquiries.');
  if (!isId(id)) throw new QueueError(NOT_FOUND);
  const city = actor.role === 'agent' ? await agentCity(actor.id, database) : null;
  await database.transaction(async (tx) => {
    const [e] = await tx
      .select({ status: enquiries.status, claimedBy: enquiries.claimedBy, route: enquiries.route, teamAt: enquiries.teamAt, tripId: enquiries.tripId, fromSeq: enquiries.fromSeq, toSeq: enquiries.toSeq })
      .from(enquiries)
      .where(eq(enquiries.id, id))
      .for('update');
    if (!e) throw new QueueError(NOT_FOUND);
    if (!OPEN_ENQUIRY.includes(e.status)) throw new QueueError('This enquiry is closed.');
    if (e.claimedBy === actor.id) return;
    if (e.claimedBy !== null) {
      const [who] = await tx.select({ name: users.name, role: users.role }).from(users).where(eq(users.id, e.claimedBy)).limit(1);
      if (actor.role === 'agent') throw new QueueError(who?.role === 'agent' ? 'Another agent has taken this one.' : TEAM_HAS_IT);
      throw new QueueError(`${who?.name ?? 'Someone'} picked this up${e.status === 'sent' ? '' : ' and is working on it'}.`);
    }
    if (actor.role === 'agent') {
      if (!inAgentWindow({ route: e.route, teamAt: e.teamAt, claimedBy: null }, now)) throw new QueueError(TEAM_HAS_IT);
      const ends = await tx
        .select({ seq: stops.seq, city: stops.city })
        .from(stops)
        .innerJoin(trips, eq(trips.routeId, stops.routeId))
        .where(and(eq(trips.id, e.tripId), inArray(stops.seq, [e.fromSeq, e.toSeq])));
      const mine = city !== null && ends.some((s) => s.city.toLowerCase() === city.toLowerCase());
      if (!mine) throw new QueueError('This enquiry is for another city.');
    }
    if (actor.role === 'team' && inAgentWindow({ route: e.route, teamAt: e.teamAt, claimedBy: null }, now)) {
      throw new QueueError(`The agents have this one until ${formatIstTime(e.teamAt)}. It comes to the team then if nobody picks it up.`);
    }
    await tx
      .update(enquiries)
      .set({ claimedBy: actor.id, claimedAt: now, ...(e.status === 'sent' ? { status: 'claimed' as const } : {}) })
      .where(eq(enquiries.id, id));
    await tx.insert(enquiryEvents).values({ enquiryId: id, kind: 'claimed', text: null, byUser: actor.id, createdAt: now });
    await logActivity(actor.id, 'claim_enquiry', 'enquiry', id, { from: e.status, as: actor.role }, tx);
    await noticeClaimed(id, actor, tx);
  });
}

/**
 * Let a claim go before seats are held. The team's own claim goes back to the team queue, unclaimed.
 * An agent's (let go by the agent, or taken back by admin) goes to the team queue too: the agents
 * had their turn. Seats already held: refused, the booking is let go first.
 */
export async function releaseEnquiry(id: number, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  if (actor?.role !== 'admin' && actor?.role !== 'team' && actor?.role !== 'agent') throw new QueueError('You cannot let this enquiry go.');
  if (!isId(id)) throw new QueueError(NOT_FOUND);
  await database.transaction(async (tx) => {
    const [e] = await tx.select({ status: enquiries.status, claimedBy: enquiries.claimedBy }).from(enquiries).where(eq(enquiries.id, id)).for('update');
    if (!e) throw new QueueError(NOT_FOUND);
    if (e.claimedBy === null) return;
    if (e.claimedBy !== actor.id && actor.role !== 'admin') throw new QueueError('Someone else has this enquiry.');
    if (e.status !== 'claimed') throw new QueueError('Seats are held for it. Let the hold go at the desk first.');
    const [who] = await tx.select({ role: users.role }).from(users).where(eq(users.id, e.claimedBy)).limit(1);
    const takenBack = who?.role === 'agent' && actor.id !== e.claimedBy;
    await tx
      .update(enquiries)
      .set({ claimedBy: null, claimedAt: null, status: 'sent', ...(who?.role === 'agent' ? { route: 'team' as const, teamAt: now } : {}) })
      .where(eq(enquiries.id, id));
    await tx.insert(enquiryEvents).values({ enquiryId: id, kind: takenBack ? 'taken_back' : 'released', text: null, byUser: actor.id, createdAt: now });
    await logActivity(actor.id, takenBack ? 'take_back_enquiry' : 'release_enquiry', 'enquiry', id, { from: e.claimedBy }, tx);
  });
}

/** Admin takes an agent's enquiry back into the team queue (an agent who is stuck must not trap a customer). */
export async function takeBack(id: number, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  if (actor?.role !== 'admin') throw new QueueError('Only the admin takes enquiries back from agents.');
  return releaseEnquiry(id, actor, now, database);
}

/** An agent's home: enquiries open for their city (window still open) and the ones they have claimed. */
export async function agentInbox(agent: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<{ open: QueueItem[]; mine: QueueItem[] }> {
  if (agent?.role !== 'agent') return { open: [], mine: [] };
  const city = await agentCity(agent.id, database);
  const [openRows, mineRows] = await Promise.all([
    city
      ? readItems(
          and(
            openOnLiveTrips(now),
            eq(enquiries.status, 'sent'),
            eq(enquiries.route, 'agents'),
            isNull(enquiries.claimedBy),
            gt(enquiries.teamAt, now),
            or(eq(fromStop.city, city), eq(toStop.city, city)),
          ),
          now,
          database,
          200,
        )
      : Promise.resolve([] as QueueItem[]),
    readItems(and(openOnLiveTrips(now), eq(enquiries.claimedBy, agent.id)), now, database, 200),
  ]);
  return {
    open: openRows.filter(notGone(now)).sort((a, b) => a.teamAt.getTime() - b.teamAt.getTime() || queueOrder(a, b)),
    mine: mineRows.filter(notGone(now)).sort(queueOrder),
  };
}

export type AgentAsk = QueueItem & { agentPhone: string | null };

/** For a conductor: enquiries claimed by agents on his trips, no seats held yet. He holds them for the agent. */
export async function agentAsks(conductor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<AgentAsk[]> {
  if (conductor?.role !== 'conductor') return [];
  const items = await readItems(and(openOnLiveTrips(now), eq(enquiries.status, 'claimed'), eq(trips.conductorId, conductor.id), eq(claimer.role, 'agent')), now, database, 200);
  const shown = items.filter(notGone(now)).filter((q) => q.bookingId === null);
  const ids = [...new Set(shown.map((q) => q.handler!.id))];
  const phones = ids.length ? await database.select({ id: users.id, phone: users.phone }).from(users).where(inArray(users.id, ids)) : [];
  return shown.sort(queueOrder).map((q) => ({ ...q, agentPhone: phones.find((p) => p.id === q.handler!.id)?.phone ?? null }));
}

/** Who works an enquiry: an agent, or the team side. For chat thread access. */
export async function enquiryOwner(
  enquiryId: number,
  database: DbOrTx = appDb,
): Promise<{ side: 'agent' | 'team'; agentId: number | null; conductorId: number | null; customerId: number } | null> {
  if (!isId(enquiryId)) return null;
  const [r] = await database
    .select({ customerId: enquiries.customerId, claimedBy: enquiries.claimedBy, role: claimer.role, conductorId: trips.conductorId })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .where(eq(enquiries.id, enquiryId))
    .limit(1);
  if (!r) return null;
  const isAgent = r.role === 'agent';
  return { side: isAgent ? 'agent' : 'team', agentId: isAgent ? r.claimedBy : null, conductorId: r.conductorId ?? null, customerId: r.customerId };
}

/**
 * Enquiries whose agent window passed with nobody claiming them: stamps `notified_team_at` and adds a
 * `to_team` event, once each. Runs inside the sweep's transaction; returns them for the notice.
 */
export async function sweepToTeam(now: Date, tx: DbOrTx): Promise<{ enquiryId: number }[]> {
  const due = await tx
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(and(eq(enquiries.route, 'agents'), eq(enquiries.status, 'sent'), isNull(enquiries.claimedBy), lte(enquiries.teamAt, now), isNull(enquiries.notifiedTeamAt)))
    .orderBy(asc(enquiries.id))
    .limit(200)
    .for('update');
  if (due.length === 0) return [];
  const ids = due.map((d) => d.id);
  await tx.update(enquiries).set({ notifiedTeamAt: now }).where(inArray(enquiries.id, ids));
  await tx.insert(enquiryEvents).values(ids.map((enquiryId) => ({ enquiryId, kind: 'to_team', text: null, byUser: null, createdAt: now })));
  return ids.map((enquiryId) => ({ enquiryId }));
}

/** Badge counts: `queue` (admin: unclaimed in the team queue plus urgent unclaimed; team: unclaimed in the team queue), `agentNew` (agent: new for his city). */
export async function queueCounts(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<{ queue: number; agentNew: number }> {
  if (viewer?.role === 'agent') return { queue: 0, agentNew: (await agentInbox(viewer, now, database)).open.length };
  if (viewer?.role !== 'admin' && viewer?.role !== 'team') return { queue: 0, agentNew: 0 };
  const items = await listQueue(viewer, now, database);
  const free = items.filter((q) => !q.handler);
  const queue = viewer.role === 'admin' ? free.filter((q) => q.side === 'team' || q.urgent).length : free.length;
  return { queue, agentNew: 0 };
}

/** The trip around an enquiry, for the agent's page: live seat counts and the conductor to call. */
export async function enquiryTrip(
  tripId: number,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ free: number; booked: number; held: number; total: number; conductor: { name: string; phone: string } | null } | null> {
  if (!isId(tripId)) return null;
  const cond = alias(users, 'eq_conductor');
  const [t] = await database
    .select({ name: cond.name, phone: cond.phone })
    .from(trips)
    .leftJoin(cond, eq(cond.id, trips.conductorId))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!t) return null;
  const c = (await tripCounts([tripId], now, database)).get(tripId) ?? { total: 0, booked: 0, held: 0, quota: 0 };
  return { total: c.total, booked: c.booked, held: c.held, free: Math.max(0, c.total - c.booked - c.held), conductor: t.name ? { name: t.name, phone: t.phone ?? '' } : null };
}

/** The enquiry's passengers and events, for the agent's page. */
export async function enquiryExtras(id: number, database: DbOrTx = appDb) {
  const by = alias(users, 'q_event_by');
  const [[e], events] = await Promise.all([
    database.select({ passengers: enquiries.passengers, seats: enquiries.seats, email: enquiries.email }).from(enquiries).where(eq(enquiries.id, id)).limit(1),
    database
      .select({ kind: enquiryEvents.kind, text: enquiryEvents.text, at: enquiryEvents.createdAt, by: by.name })
      .from(enquiryEvents)
      .leftJoin(by, eq(by.id, enquiryEvents.byUser))
      .where(eq(enquiryEvents.enquiryId, id))
      .orderBy(asc(enquiryEvents.createdAt), asc(enquiryEvents.id)),
  ]);
  return {
    passengers: e ? parseJson<EnquiryPassenger[]>(e.passengers) : [],
    seats: e ? parseJson<EnquirySeat[]>(e.seats) : [],
    email: e?.email ?? null,
    events,
  };
}

/** "Asha has it, since 9:12 PM": the handler line for a queue row. */
export function handlerWords(q: QueueItem, now: Date): string | null {
  if (!q.handler) return null;
  const who = q.handler.role === 'agent' ? `Agent ${q.handler.name}` : q.handler.name;
  return q.claimedAt ? `${who}, ${formatTimeAgo(q.claimedAt, now)}` : who;
}
