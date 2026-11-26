import { and, asc, count, countDistinct, desc, eq, gt, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingItems, bookingPassengers, bookings, buses, commissionEntries, enquiries, routes, seatLegs, seatRequests, seats, stops, trips, users } from '@/lib/db/schema';
import { addDays } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { chatsWaiting } from '@/lib/server/chat';
import { cancellationsWeek } from '@/lib/server/cancellations';
import { listCrew } from '@/lib/server/crew';
import { documentsNeedingRenewal, type RenewalEntry } from '@/lib/server/crew-documents';
import { tripCounts, type TripCount } from '@/lib/server/desk';
import { listMyEnquiries, type MyEnquiryCard } from '@/lib/server/enquiries';
import { getOverview, recentActivity, type ActivityEntry, type Overview } from '@/lib/server/overview';
import { requestCount, requestsWaiting, type RequestCard } from '@/lib/server/requests';
import { listTrips, upcomingTrips, type TripRow, type UpcomingTrip } from '@/lib/server/trips';

/* The home dashboard of every role, one read per role. Real figures only, from today's tables:
   bookings, their items and passengers, seat requests, enquiries, trips. Every query is grouped
   or bounded (no query per row). Days are India days; money is whole paise.
   Cards whose tables are still being built (payments, cancellations, agents, chats) each have one
   loader below marked TODO(step6-8) that returns null until then; the card says "No data yet". */

const MIN = 60_000;
const IST_OFFSET_MS = 330 * MIN;
const OPEN_ENQUIRY = ['sent', 'claimed', 'seats_held', 'payment_check'] as const;
export type OpenEnquiryStatus = (typeof OPEN_ENQUIRY)[number];

const num = (v: unknown) => Number(v ?? 0) || 0;
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/** The instant an India day ("2026-11-26") begins. */
export function istDayStart(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MS);
}

/** Today, tomorrow and the 7-day window ending today, as India days and their bounds. */
export function istWindow(now: Date) {
  const today = istDateKey(now);
  const tomorrow = addDays(today, 1);
  const weekFirst = addDays(today, -6);
  return {
    today,
    tomorrow,
    weekFirst,
    todayStart: istDayStart(today),
    tomorrowStart: istDayStart(tomorrow),
    dayAfterStart: istDayStart(addDays(today, 2)),
    weekStart: istDayStart(weekFirst),
  };
}

/** Stops of these routes, for city names and stop times. One query. */
async function routeStops(routeIds: number[], database: DbOrTx) {
  const ids = [...new Set(routeIds)].filter(isId);
  if (ids.length === 0) return new Map<number, { seq: number; city: string; point: string; minutesFromStart: number }[]>();
  const rows = await database
    .select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, point: stops.point, minutesFromStart: stops.minutesFromStart })
    .from(stops)
    .where(inArray(stops.routeId, ids))
    .orderBy(asc(stops.routeId), asc(stops.seq));
  const out = new Map<number, typeof rows>();
  for (const r of rows) out.set(r.routeId, [...(out.get(r.routeId) ?? []), r]);
  return out;
}

function stopOf(list: { seq: number; city: string; point: string; minutesFromStart: number }[] | undefined, seq: number) {
  return list?.find((s) => s.seq === seq);
}

/* ---------- shared figures ---------- */

export type FillTrip = {
  id: number;
  departAt: Date;
  routeName: string;
  busCode: string;
  status: 'scheduled' | 'cancelled' | 'departed';
} & TripCount;

export type Sales = { bookings: number; seats: number; takingsPaise: number };
export type ChannelRow = { channel: 'admin' | 'team' | 'conductor'; bookings: number; seats: number; takingsPaise: number };
export type RouteOccupancy = { routeId: number; routeName: string; trips: number; soldSteps: number; capacitySteps: number; pct: number };

/** Confirmed sales today and over the last 7 India days, by channel. Two grouped queries. */
async function salesByChannel(now: Date, database: DbOrTx) {
  const w = istWindow(now);
  const inWeek = and(eq(bookings.status, 'confirmed'), gte(bookings.confirmedAt, w.weekStart), lt(bookings.confirmedAt, w.tomorrowStart));
  const isToday = sql`${bookings.confirmedAt} >= ${w.todayStart}`;
  const [money, seatRows] = await Promise.all([
    database
      .select({
        channel: bookings.channel,
        n: count(),
        paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)`,
        nToday: sql<string>`coalesce(sum(case when ${isToday} then 1 else 0 end), 0)`,
        paiseToday: sql<string>`coalesce(sum(case when ${isToday} then ${bookings.totalPaise} else 0 end), 0)`,
      })
      .from(bookings)
      .where(inWeek)
      .groupBy(bookings.channel),
    database
      .select({
        channel: bookings.channel,
        n: count(),
        nToday: sql<string>`coalesce(sum(case when ${isToday} then 1 else 0 end), 0)`,
      })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      // a seat added for the rest of a passenger's way is the same passenger: one seat sold
      .where(and(inWeek, eq(bookingItems.isExtra, false)))
      .groupBy(bookings.channel),
  ]);
  const channels: ChannelRow[] = (['admin', 'team', 'conductor'] as const).map((channel) => {
    const m = money.find((r) => r.channel === channel);
    const s = seatRows.find((r) => r.channel === channel);
    return { channel, bookings: num(m?.n), seats: num(s?.n), takingsPaise: num(m?.paise) };
  });
  const today: Sales = {
    bookings: money.reduce((a, r) => a + num(r.nToday), 0),
    seats: seatRows.reduce((a, r) => a + num(r.nToday), 0),
    takingsPaise: money.reduce((a, r) => a + num(r.paiseToday), 0),
  };
  const week: Sales = {
    bookings: channels.reduce((a, c) => a + c.bookings, 0),
    seats: channels.reduce((a, c) => a + c.seats, 0),
    takingsPaise: channels.reduce((a, c) => a + c.takingsPaise, 0),
  };
  return { today, week, channels };
}

/**
 * How full each route ran over the last 7 India days (trips leaving from 6 days ago to tonight, not
 * cancelled): seat-stops sold out of seat-stops on offer. A 2-seat bus with one seat sold on half a
 * 2-step route is 1 of 4, 25 %. Four grouped queries, whatever the number of trips.
 */
export async function occupancyByRoute(now: Date, database: DbOrTx = appDb): Promise<RouteOccupancy[]> {
  const w = istWindow(now);
  const tripRows = await database
    .select({ id: trips.id, routeId: trips.routeId, busId: trips.busId, routeName: routes.name })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .where(and(ne(trips.status, 'cancelled'), gte(trips.departAt, w.weekStart), lt(trips.departAt, w.tomorrowStart)))
    .limit(2000);
  if (tripRows.length === 0) return [];
  const busIds = [...new Set(tripRows.map((t) => t.busId))];
  const routeIds = [...new Set(tripRows.map((t) => t.routeId))];
  const tripIds = tripRows.map((t) => t.id);
  const [seatCounts, lastStops, sold] = await Promise.all([
    database.select({ busId: seats.busId, n: count() }).from(seats).where(inArray(seats.busId, busIds)).groupBy(seats.busId),
    database
      .select({ routeId: stops.routeId, last: sql<number>`max(${stops.seq})` })
      .from(stops)
      .where(inArray(stops.routeId, routeIds))
      .groupBy(stops.routeId),
    database
      .select({ tripId: seatLegs.tripId, steps: sql<string>`coalesce(sum(${seatLegs.toSeq} - ${seatLegs.fromSeq}), 0)` })
      .from(seatLegs)
      .where(and(inArray(seatLegs.tripId, tripIds), eq(seatLegs.kind, 'booked')))
      .groupBy(seatLegs.tripId),
  ]);
  const byRoute = new Map<number, RouteOccupancy>();
  for (const t of tripRows) {
    const seatsOnBus = num(seatCounts.find((s) => s.busId === t.busId)?.n);
    const steps = num(lastStops.find((s) => s.routeId === t.routeId)?.last);
    const r = byRoute.get(t.routeId) ?? { routeId: t.routeId, routeName: t.routeName, trips: 0, soldSteps: 0, capacitySteps: 0, pct: 0 };
    r.trips += 1;
    r.capacitySteps += seatsOnBus * steps;
    r.soldSteps += num(sold.find((s) => s.tripId === t.id)?.steps);
    byRoute.set(t.routeId, r);
  }
  return [...byRoute.values()]
    .map((r) => ({ ...r, pct: r.capacitySteps > 0 ? Math.round((Math.min(r.soldSteps, r.capacitySteps) / r.capacitySteps) * 100) : 0 }))
    .sort((a, b) => b.pct - a.pct || a.routeName.localeCompare(b.routeName));
}

/** Trips leaving between two instants, soonest first, with how full each is. */
async function fillTrips(from: Date, to: Date, now: Date, database: DbOrTx, limit = 40): Promise<FillTrip[]> {
  const rows = await database
    .select({ id: trips.id, departAt: trips.departAt, status: trips.status, routeName: routes.name, busCode: buses.code })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(gte(trips.departAt, from), lt(trips.departAt, to)))
    .orderBy(asc(trips.departAt), asc(trips.id))
    .limit(limit);
  const counts = await tripCounts(
    rows.map((r) => r.id),
    now,
    database,
  );
  return rows.map((r) => ({ ...r, ...(counts.get(r.id) ?? { total: 0, booked: 0, held: 0, quota: 0 }) }));
}

/* ---------- cards waiting on step 6 to 8 tables ---------- */

export type PaymentsToCheck = { count: number; oldestAt: Date | null; items: { id: number; code: string; amountPaise: number; at: Date }[] };
export type CancellationsSummary = { week: number; refundsPaise: number };
export type AgentRank = { agentId: number; name: string; bookings: number; takingsPaise: number; commissionPaise: number };
export type ChatsWaiting = { count: number; items: { id: number; customer: string; lastAt: Date; preview: string }[] };

// TODO(step6-8): UPI payments marked paid by customers and not yet checked by staff (payments table).
export async function loadPaymentsToCheck(_now: Date, database: DbOrTx = appDb): Promise<PaymentsToCheck | null> {
  const { waitingSummary } = await import('@/lib/server/payments');
  return waitingSummary(database);
}

/** Cancellations approved and refunds paid over the last 7 days (lib/server/cancellations.ts). */
export async function loadCancellations(now: Date, database: DbOrTx = appDb): Promise<CancellationsSummary | null> {
  return cancellationsWeek(now, database);
}

/** Agents by confirmed bookings this India month, with their takings and the commission on them (earned less reversed). */
export async function loadAgentRanking(now: Date, database: DbOrTx = appDb): Promise<AgentRank[] | null> {
  const month = istDateKey(now).slice(0, 8) + '01';
  const from = istDayStart(month);
  const rows = await database
    .select({ agentId: bookings.agentId, name: users.name, n: count(), paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)` })
    .from(bookings)
    .innerJoin(users, eq(users.id, bookings.agentId))
    .where(and(eq(bookings.status, 'confirmed'), gte(bookings.confirmedAt, from)))
    .groupBy(bookings.agentId, users.name);
  const ids = rows.map((r) => r.agentId).filter(isId);
  const commission = ids.length
    ? await database
        .select({ agentId: commissionEntries.agentId, paise: sql<string>`coalesce(sum(${commissionEntries.amountPaise}), 0)` })
        .from(commissionEntries)
        .innerJoin(bookings, eq(bookings.id, commissionEntries.bookingId))
        .where(and(inArray(commissionEntries.agentId, ids), gte(bookings.confirmedAt, from)))
        .groupBy(commissionEntries.agentId)
    : [];
  return rows
    .filter((r) => isId(r.agentId))
    .map((r) => ({
      agentId: r.agentId as number,
      name: r.name,
      bookings: num(r.n),
      takingsPaise: num(r.paise),
      commissionPaise: num(commission.find((c) => c.agentId === r.agentId)?.paise),
    }))
    .sort((a, b) => b.bookings - a.bookings || b.takingsPaise - a.takingsPaise || a.name.localeCompare(b.name));
}

/** Customers' chats whose latest message is the customer's, on the team side (lib/server/chat.ts). */
export async function loadChatsWaiting(viewer: SessionUser, now: Date, database: DbOrTx = appDb): Promise<ChatsWaiting | null> {
  return chatsWaiting(viewer, now, database);
}

/* ---------- admin ---------- */

export type LiveCounts = { holds: number; heldSeats: number; requests: number; escalated: number };
export type EnquiryCounts = { open: number; unclaimed: number; urgent: number; byStatus: Record<OpenEnquiryStatus, number> };

export type AdminDash = {
  setup: Overview['setup'];
  needConductors: boolean;
  /** Today's departures, with how full each is. */
  departures: FillTrip[];
  sales: { today: Sales; week: Sales };
  occupancy: RouteOccupancy[];
  channels: ChannelRow[];
  live: LiveCounts;
  enquiries: EnquiryCounts;
  renewals: RenewalEntry[];
  hasCrew: boolean;
  activity: ActivityEntry[];
  payments: PaymentsToCheck | null;
  cancellations: CancellationsSummary | null;
  agents: AgentRank[] | null;
};

/** Live holds (bookings on hold, not run out) and seat requests waiting, with how many reached admin and the team. */
export async function liveCounts(now: Date, database: DbOrTx = appDb): Promise<LiveCounts> {
  const liveHold = and(eq(bookings.status, 'held'), gt(bookings.holdExpiresAt, now));
  const [[h], [r]] = await Promise.all([
    database
      .select({ n: countDistinct(bookings.id), seats: count(bookingItems.id) })
      .from(bookings)
      .leftJoin(bookingItems, eq(bookingItems.bookingId, bookings.id))
      .where(liveHold),
    database
      .select({ n: count(), escalated: sql<string>`coalesce(sum(case when ${seatRequests.escalatesAt} <= ${now} then 1 else 0 end), 0)` })
      .from(seatRequests)
      .innerJoin(bookings, eq(bookings.id, seatRequests.bookingId))
      .innerJoin(trips, eq(trips.id, seatRequests.tripId))
      .where(and(eq(seatRequests.status, 'pending'), liveHold, ne(trips.status, 'cancelled'))),
  ]);
  return { holds: num(h?.n), heldSeats: num(h?.seats), requests: num(r?.n), escalated: num(r?.escalated) };
}

/** Enquiries still open on trips yet to leave, by status; urgent = the bus leaves today or tomorrow (India). */
export async function enquiryCounts(now: Date, database: DbOrTx = appDb): Promise<EnquiryCounts> {
  const w = istWindow(now);
  const rows = await database
    .select({ status: enquiries.status, n: count(), urgent: sql<string>`coalesce(sum(case when ${trips.departAt} < ${w.dayAfterStart} then 1 else 0 end), 0)` })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .where(and(inArray(enquiries.status, [...OPEN_ENQUIRY]), ne(trips.status, 'cancelled'), gt(trips.departAt, now)))
    .groupBy(enquiries.status);
  const byStatus = { sent: 0, claimed: 0, seats_held: 0, payment_check: 0 } as Record<OpenEnquiryStatus, number>;
  let urgent = 0;
  for (const r of rows) {
    if ((OPEN_ENQUIRY as readonly string[]).includes(r.status)) byStatus[r.status as OpenEnquiryStatus] = num(r.n);
    urgent += num(r.urgent);
  }
  const open = Object.values(byStatus).reduce((a, b) => a + b, 0);
  return { open, unclaimed: byStatus.sent, urgent, byStatus };
}

export async function adminDashboard(now: Date, database: DbOrTx = appDb): Promise<AdminDash> {
  const w = istWindow(now);
  const [overview, departures, sales, occupancy, live, enq, renewals, crewList, activity, payments, cancellations, agents] = await Promise.all([
    getOverview(now, database),
    fillTrips(w.todayStart, w.tomorrowStart, now, database),
    salesByChannel(now, database),
    occupancyByRoute(now, database),
    liveCounts(now, database),
    enquiryCounts(now, database),
    documentsNeedingRenewal(w.today, database),
    listCrew({ status: 'active' }, database),
    recentActivity(8, database),
    loadPaymentsToCheck(now, database),
    loadCancellations(now, database),
    loadAgentRanking(now, database),
  ]);
  return {
    setup: overview.setup,
    needConductors: overview.staff.conductors < Math.max(1, overview.busesInService),
    departures,
    sales: { today: sales.today, week: sales.week },
    occupancy,
    channels: sales.channels,
    live,
    enquiries: enq,
    renewals,
    hasCrew: crewList.length > 0,
    activity,
    payments,
    cancellations,
    agents,
  };
}

/* ---------- ticket team ---------- */

export type QueueEnquiry = {
  id: number;
  tripId: number;
  status: OpenEnquiryStatus;
  mine: boolean;
  customerName: string;
  passengers: number;
  totalPaise: number;
  fromSeq: number;
  toSeq: number;
  fromCity: string;
  toCity: string;
  boardAt: Date;
  routeName: string;
  busCode: string;
  createdAt: Date;
  /** The customer boards today or tomorrow (India). */
  urgent: boolean;
};

export type MyHold = { id: number; code: string; tripId: number; routeName: string; busCode: string; departAt: Date; seats: number; totalPaise: number; expiresAt: Date };

export type TeamDash = {
  enquiries: { items: QueueEnquiry[]; total: number };
  holds: MyHold[];
  requests: { items: RequestCard[]; total: number };
  today: { key: string; trips: TripRow[] };
  tomorrow: { key: string; trips: TripRow[] };
  chats: ChatsWaiting | null;
};

/**
 * The enquiries for the ticket team to work: nobody's yet (sent), or picked up by this person and
 * still open, on trips yet to leave. Urgent first (boarding today or tomorrow), then by boarding time.
 */
export async function enquiryQueue(viewer: SessionUser, now: Date, limit: number, database: DbOrTx = appDb) {
  if (!isId(viewer?.id)) return { items: [] as QueueEnquiry[], total: 0 };
  const w = istWindow(now);
  const where = and(
    // new ones only once they are the team's (step 6 routing: the agents have them until team_at)
    or(and(eq(enquiries.status, 'sent'), or(eq(enquiries.route, 'team'), lte(enquiries.teamAt, now))), and(eq(enquiries.claimedBy, viewer.id), inArray(enquiries.status, ['claimed', 'seats_held', 'payment_check']))),
    ne(trips.status, 'cancelled'),
    gt(trips.departAt, now),
  );
  const [rows, [c]] = await Promise.all([
    database
      .select({
        id: enquiries.id,
        tripId: enquiries.tripId,
        status: enquiries.status,
        claimedBy: enquiries.claimedBy,
        passengers: enquiries.passengers,
        totalPaise: enquiries.totalPaise,
        fromSeq: enquiries.fromSeq,
        toSeq: enquiries.toSeq,
        createdAt: enquiries.createdAt,
        customerName: users.name,
        departAt: trips.departAt,
        routeId: trips.routeId,
        routeName: routes.name,
        busCode: buses.code,
      })
      .from(enquiries)
      .innerJoin(trips, eq(trips.id, enquiries.tripId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .innerJoin(buses, eq(buses.id, trips.busId))
      .innerJoin(users, eq(users.id, enquiries.customerId))
      .where(where)
      // the soonest buses first, so the urgent ones are always inside the limit
      .orderBy(asc(trips.departAt), asc(enquiries.createdAt), asc(enquiries.id))
      .limit(Math.min(Math.max(1, limit), 100)),
    database.select({ n: count() }).from(enquiries).innerJoin(trips, eq(trips.id, enquiries.tripId)).where(where),
  ]);
  const stopMap = await routeStops(
    rows.map((r) => r.routeId),
    database,
  );
  const items = rows
    .map((r): QueueEnquiry => {
      const list = stopMap.get(r.routeId);
      const from = stopOf(list, r.fromSeq);
      const to = stopOf(list, r.toSeq);
      const boardAt = new Date(r.departAt.getTime() + (from?.minutesFromStart ?? 0) * MIN);
      const day = istDateKey(boardAt);
      const pax = Array.isArray(r.passengers) ? r.passengers.length : typeof r.passengers === 'string' ? safeLength(r.passengers) : 0;
      return {
        id: r.id,
        tripId: r.tripId,
        status: r.status as OpenEnquiryStatus,
        mine: r.claimedBy === viewer.id,
        customerName: r.customerName,
        passengers: pax,
        totalPaise: r.totalPaise,
        fromSeq: r.fromSeq,
        toSeq: r.toSeq,
        fromCity: from?.city ?? `Stop ${r.fromSeq + 1}`,
        toCity: to?.city ?? `Stop ${r.toSeq + 1}`,
        boardAt,
        routeName: r.routeName,
        busCode: r.busCode,
        createdAt: r.createdAt,
        urgent: day === w.today || day === w.tomorrow,
      };
    })
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.boardAt.getTime() - b.boardAt.getTime() || a.id - b.id);
  return { items, total: num(c?.n) };
}

function safeLength(json: string): number {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.length : 0;
  } catch {
    return 0;
  }
}

/** This person's own holds still running, soonest to run out first. */
export async function myLiveHolds(viewer: SessionUser, now: Date, database: DbOrTx = appDb): Promise<MyHold[]> {
  if (!isId(viewer?.id)) return [];
  const rows = await database
    .select({
      id: bookings.id,
      code: bookings.code,
      tripId: bookings.tripId,
      totalPaise: bookings.totalPaise,
      expiresAt: bookings.holdExpiresAt,
      departAt: trips.departAt,
      routeName: routes.name,
      busCode: buses.code,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(eq(bookings.bookedBy, viewer.id), eq(bookings.status, 'held'), gt(bookings.holdExpiresAt, now)))
    .orderBy(asc(bookings.holdExpiresAt), asc(bookings.id))
    .limit(20);
  if (rows.length === 0) return [];
  const seatRows = await database
    .select({ bookingId: bookingItems.bookingId, n: count() })
    .from(bookingItems)
    .where(inArray(
      bookingItems.bookingId,
      rows.map((r) => r.id),
    ))
    .groupBy(bookingItems.bookingId);
  return rows.map((r) => ({ ...r, expiresAt: r.expiresAt!, seats: num(seatRows.find((s) => s.bookingId === r.id)?.n) }));
}

export async function teamDashboard(viewer: SessionUser, now: Date, database: DbOrTx = appDb): Promise<TeamDash> {
  const w = istWindow(now);
  const [queue, holds, waiting, total, todays, tomorrows, chats] = await Promise.all([
    enquiryQueue(viewer, now, 30, database),
    myLiveHolds(viewer, now, database),
    requestsWaiting(viewer, now, database),
    requestCount(viewer, now, database),
    listTrips({ istDate: w.today }, database),
    listTrips({ istDate: w.tomorrow }, database),
    loadChatsWaiting(viewer, now, database),
  ]);
  return {
    enquiries: queue,
    holds,
    requests: { items: waiting.slice(0, 5), total },
    today: { key: w.today, trips: todays },
    tomorrow: { key: w.tomorrow, trips: tomorrows },
    chats,
  };
}

/* ---------- conductor ---------- */

export type ManifestRow = { bookingId: number; code: string; name: string; age: number; seatLabel: string; fromCity: string; toCity: string; phone: string };

export type ConductorTakings = { bookings: number; seats: number; takingsPaise: number; days: { key: string; paise: number }[] };

export type ConductorDash = {
  next: (UpcomingTrip & TripCount) | null;
  /** Confirmed passengers on the next trip, by seat. */
  manifest: ManifestRow[];
  upcoming: (UpcomingTrip & TripCount)[];
  requests: { items: RequestCard[]; total: number };
  takings: ConductorTakings;
};

/** Confirmed passengers of one trip, seat by seat, with where each boards and gets off. */
export async function tripManifest(tripId: number, database: DbOrTx = appDb): Promise<ManifestRow[]> {
  if (!isId(tripId)) return [];
  const rows = await database
    .select({
      bookingId: bookings.id,
      code: bookings.code,
      phone: bookings.contactPhone,
      routeId: trips.routeId,
      name: bookingPassengers.name,
      age: bookingPassengers.age,
      seatLabel: bookingItems.seatLabel,
      fromSeq: bookingItems.fromSeq,
      toSeq: bookingItems.toSeq,
    })
    .from(bookingItems)
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(bookingPassengers, eq(bookingPassengers.id, bookingItems.passengerId))
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .where(and(eq(bookings.tripId, tripId), eq(bookings.status, 'confirmed')))
    .orderBy(asc(bookingItems.fromSeq), asc(bookingItems.seatLabel), asc(bookingItems.id))
    .limit(120);
  const stopMap = await routeStops(
    rows.map((r) => r.routeId),
    database,
  );
  return rows.map((r) => {
    const list = stopMap.get(r.routeId);
    return {
      bookingId: r.bookingId,
      code: r.code,
      name: r.name,
      age: r.age,
      seatLabel: r.seatLabel,
      phone: r.phone,
      fromCity: stopOf(list, r.fromSeq)?.city ?? `Stop ${r.fromSeq + 1}`,
      toCity: stopOf(list, r.toSeq)?.city ?? `Stop ${r.toSeq + 1}`,
    };
  });
}

/**
 * What this conductor took over the last 7 India days: bookings he confirmed on trips he conducts
 * (never another trip of his usual bus), by day.
 */
export async function conductorTakings(viewer: SessionUser, now: Date, database: DbOrTx = appDb): Promise<ConductorTakings> {
  const w = istWindow(now);
  const days = Array.from({ length: 7 }, (_, i) => ({ key: addDays(w.weekFirst, i), paise: 0 }));
  if (!isId(viewer?.id)) return { bookings: 0, seats: 0, takingsPaise: 0, days };
  const mine = and(
    eq(bookings.status, 'confirmed'),
    eq(bookings.confirmedBy, viewer.id),
    eq(trips.conductorId, viewer.id),
    gte(bookings.confirmedAt, w.weekStart),
    lt(bookings.confirmedAt, w.tomorrowStart),
  );
  const [rows, [s]] = await Promise.all([
    database
      .select({ id: bookings.id, at: bookings.confirmedAt, paise: bookings.totalPaise })
      .from(bookings)
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .where(mine)
      .orderBy(desc(bookings.confirmedAt))
      .limit(2000),
    database
      .select({ n: count() })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .where(and(mine, eq(bookingItems.isExtra, false))),
  ]);
  for (const r of rows) {
    if (!r.at) continue;
    const day = days.find((d) => d.key === istDateKey(r.at!));
    if (day) day.paise += r.paise;
  }
  return { bookings: rows.length, seats: num(s?.n), takingsPaise: rows.reduce((a, r) => a + r.paise, 0), days };
}

export async function conductorDashboard(viewer: SessionUser, now: Date, database: DbOrTx = appDb): Promise<ConductorDash> {
  const empty = { next: null, manifest: [], upcoming: [], requests: { items: [], total: 0 }, takings: { bookings: 0, seats: 0, takingsPaise: 0, days: [] } };
  if (viewer?.role !== 'conductor' || !isId(viewer.id)) return empty;
  const [list, waiting, total, takings] = await Promise.all([
    upcomingTrips({ conductorId: viewer.id }, { now, limit: 8 }, database),
    requestsWaiting(viewer, now, database),
    requestCount(viewer, now, database),
    conductorTakings(viewer, now, database),
  ]);
  const counts = await tripCounts(
    list.map((t) => t.id),
    now,
    database,
  );
  const upcoming = list.map((t) => ({ ...t, ...(counts.get(t.id) ?? { total: 0, booked: 0, held: 0, quota: 0 }) }));
  const next = upcoming[0] ?? null;
  return {
    next,
    manifest: next ? await tripManifest(next.id, database) : [],
    upcoming: upcoming.slice(1),
    requests: { items: waiting.slice(0, 5), total },
    takings,
  };
}

/* ---------- customer (My trips) ---------- */

export type MyTicket = {
  id: number;
  code: string;
  token: string;
  status: 'confirmed' | 'cancelled';
  enquiryId: number | null;
  createdAt: Date;
  fromCity: string;
  fromPoint: string;
  toCity: string;
  toPoint: string;
  boardAt: Date;
  dropAt: Date;
  busName: string;
  busCode: string;
  seats: string[];
  totalPaise: number;
  tripStatus: 'scheduled' | 'cancelled' | 'departed';
};

export type NextTrip = { kind: 'ticket'; ticket: MyTicket } | { kind: 'enquiry'; enquiry: MyEnquiryCard };

export type CustomerHome = {
  next: NextTrip | null;
  upcoming: { tickets: MyTicket[]; enquiries: MyEnquiryCard[] };
  earlier: { tickets: MyTicket[]; enquiries: MyEnquiryCard[] };
  /** Open enquiries by status, for the status strip. */
  enquiryStatus: Record<OpenEnquiryStatus, number>;
  bookAgain: { fromCity: string; toCity: string } | null;
};

/** A customer's own tickets (bookings made for them, confirmed or later cancelled), newest first. */
export async function myTickets(customerId: number, database: DbOrTx = appDb): Promise<MyTicket[]> {
  if (!isId(customerId)) return [];
  const rows = await database
    .select({
      id: bookings.id,
      code: bookings.code,
      token: bookings.ticketToken,
      status: bookings.status,
      enquiryId: bookings.enquiryId,
      createdAt: bookings.createdAt,
      fromSeq: bookings.fromSeq,
      toSeq: bookings.toSeq,
      totalPaise: bookings.totalPaise,
      routeId: trips.routeId,
      departAt: trips.departAt,
      tripStatus: trips.status,
      busName: buses.name,
      busCode: buses.code,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(eq(bookings.customerId, customerId), inArray(bookings.status, ['confirmed', 'cancelled'])))
    .orderBy(desc(bookings.createdAt), desc(bookings.id))
    .limit(100);
  if (rows.length === 0) return [];
  const [stopMap, items] = await Promise.all([
    routeStops(
      rows.map((r) => r.routeId),
      database,
    ),
    database
      .select({ bookingId: bookingItems.bookingId, label: bookingItems.seatLabel })
      .from(bookingItems)
      .where(inArray(
        bookingItems.bookingId,
        rows.map((r) => r.id),
      ))
      .orderBy(asc(bookingItems.id)),
  ]);
  return rows.map((r) => {
    const list = stopMap.get(r.routeId);
    const from = stopOf(list, r.fromSeq);
    const to = stopOf(list, r.toSeq);
    return {
      id: r.id,
      code: r.code,
      token: r.token,
      status: r.status as MyTicket['status'],
      enquiryId: r.enquiryId,
      createdAt: r.createdAt,
      fromCity: from?.city ?? 'Boarding stop',
      fromPoint: from?.point ?? '',
      toCity: to?.city ?? 'Drop stop',
      toPoint: to?.point ?? '',
      boardAt: new Date(r.departAt.getTime() + (from?.minutesFromStart ?? 0) * MIN),
      dropAt: new Date(r.departAt.getTime() + (to?.minutesFromStart ?? 0) * MIN),
      busName: r.busName,
      busCode: r.busCode,
      seats: [...new Set(items.filter((i) => i.bookingId === r.id).map((i) => i.label))],
      totalPaise: r.totalPaise,
      tripStatus: r.tripStatus,
    };
  });
}

export async function customerHome(viewer: SessionUser, now: Date, database: DbOrTx = appDb): Promise<CustomerHome> {
  const [tickets, allEnquiries] = await Promise.all([myTickets(viewer.id, database), listMyEnquiries(viewer.id, database)]);
  // an enquiry that became a ticket shows once, as the ticket
  const ticketed = new Set(tickets.map((t) => t.enquiryId).filter(isId));
  const enqs = allEnquiries.filter((e) => !ticketed.has(e.id));

  const ticketAhead = (t: MyTicket) => t.status === 'confirmed' && t.tripStatus !== 'cancelled' && t.dropAt.getTime() > now.getTime();
  const enquiryOpen = (e: MyEnquiryCard) =>
    e.status !== 'cancelled' && e.status !== 'expired' && e.tripStatus !== 'cancelled' && e.boardAt.getTime() > now.getTime();

  const upTickets = tickets.filter(ticketAhead).sort((a, b) => a.boardAt.getTime() - b.boardAt.getTime());
  const upEnquiries = enqs.filter(enquiryOpen).sort((a, b) => a.boardAt.getTime() - b.boardAt.getTime());
  const next: NextTrip | null = upTickets[0]
    ? { kind: 'ticket', ticket: upTickets[0] }
    : upEnquiries[0]
      ? { kind: 'enquiry', enquiry: upEnquiries[0] }
      : null;

  const enquiryStatus = { sent: 0, claimed: 0, seats_held: 0, payment_check: 0 } as Record<OpenEnquiryStatus, number>;
  for (const e of upEnquiries) if ((OPEN_ENQUIRY as readonly string[]).includes(e.status)) enquiryStatus[e.status as OpenEnquiryStatus] += 1;

  // the most recent route asked for or travelled, for "Book again"
  const lastT = tickets[0];
  const lastE = enqs[0];
  const last = lastT && (!lastE || lastT.createdAt >= lastE.createdAt) ? lastT : lastE;

  return {
    next,
    upcoming: {
      tickets: next?.kind === 'ticket' ? upTickets.slice(1) : upTickets,
      enquiries: next?.kind === 'enquiry' ? upEnquiries.slice(1) : upEnquiries,
    },
    earlier: { tickets: tickets.filter((t) => !ticketAhead(t)), enquiries: enqs.filter((e) => !enquiryOpen(e)) },
    enquiryStatus,
    bookAgain: last ? { fromCity: last.fromCity, toCity: last.toCity } : null,
  };
}

// re-exported for the pages' types
export type { RequestCard, TripRow, UpcomingTrip, RenewalEntry, ActivityEntry, MyEnquiryCard };
