import { and, count, desc, eq, gte, inArray, isNotNull, lt, lte, ne, sql } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { agentProfiles, bookings, buses, cancellations, chatMessages, chatThreads, commissionEntries, enquiries, routes, seatLegs, seats, stops, trips, upiIds, users } from '@/lib/db/schema';
import { daysOf, median, percentile, rangeBounds, type Range } from '@/lib/domain/reports';

/* The admin's reports, read only. Every figure is one grouped query over an indexed range (no query
   per row). Days are India days; money is whole paise.
   - takings: confirmed bookings by confirmation time (a booking cancelled later still counts: it was
     paid), refunds by the time they were paid, net = takings minus refunds paid;
   - occupancy: seat-steps sold out of seats x route steps, for trips that have left in the range;
   - team response: from an enquiry reaching the team (its team_at, or its creation when sent straight
     to the team) to the first staff claim or staff chat message. */

const IST = sql.raw('330');
const num = (v: unknown) => Number(v ?? 0) || 0;
/** An India day key ("2026-11-26") of a UTC DATETIME column. */
const istDay = (col: unknown) => sql<string>`date_format(date_add(${col}, interval ${IST} minute), '%Y-%m-%d')`;
const PAID = inArray(bookings.status, ['confirmed', 'cancelled']);

function paidIn(r: Range) {
  const b = rangeBounds(r);
  return and(PAID, gte(bookings.confirmedAt, b.start), lt(bookings.confirmedAt, b.end));
}

/* ---------- takings ---------- */

export type TakingsReport = {
  totals: { grossPaise: number; refundsPaise: number; netPaise: number; bookings: number };
  byRoute: { routeId: number; name: string; bookings: number; grossPaise: number }[];
  byDay: { day: string; grossPaise: number; refundsPaise: number }[];
  /** `upiId` null = "Marked paid by staff". */
  byUpi: { upiId: number | null; vpa: string; grossPaise: number; bookings: number }[];
};

export async function takingsReport(range: Range, database: DbOrTx = appDb): Promise<TakingsReport> {
  const b = rangeBounds(range);
  const where = paidIn(range);
  const refundedIn = and(eq(cancellations.status, 'refunded'), gte(cancellations.refundedAt, b.start), lt(cancellations.refundedAt, b.end));
  const [routeRows, dayRows, upiRows, refundRows] = await Promise.all([
    database
      .select({ routeId: trips.routeId, name: routes.name, n: count(), paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)` })
      .from(bookings)
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .where(where)
      .groupBy(trips.routeId, routes.name),
    database
      .select({ day: istDay(bookings.confirmedAt), paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)` })
      .from(bookings)
      .where(where)
      .groupBy(istDay(bookings.confirmedAt)),
    database
      .select({ upiId: bookings.paidUpiId, vpa: upiIds.vpa, n: count(), paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)` })
      .from(bookings)
      .leftJoin(upiIds, eq(upiIds.id, bookings.paidUpiId))
      .where(where)
      .groupBy(bookings.paidUpiId, upiIds.vpa),
    database
      .select({ day: istDay(cancellations.refundedAt), paise: sql<string>`coalesce(sum(${cancellations.refundPaise}), 0)` })
      .from(cancellations)
      .where(refundedIn)
      .groupBy(istDay(cancellations.refundedAt)),
  ]);
  const byRoute = routeRows
    .map((r) => ({ routeId: r.routeId, name: r.name, bookings: num(r.n), grossPaise: num(r.paise) }))
    .sort((a, c) => c.grossPaise - a.grossPaise || a.name.localeCompare(c.name));
  const gross = new Map(dayRows.map((d) => [d.day, num(d.paise)]));
  const refunds = new Map(refundRows.map((d) => [d.day, num(d.paise)]));
  const byDay = daysOf(range).map((day) => ({ day, grossPaise: gross.get(day) ?? 0, refundsPaise: refunds.get(day) ?? 0 }));
  const byUpi = upiRows
    .map((r) => ({ upiId: r.upiId ?? null, vpa: r.upiId ? (r.vpa ?? `UPI ID ${r.upiId}`) : 'Marked paid by staff', grossPaise: num(r.paise), bookings: num(r.n) }))
    .sort((a, c) => c.grossPaise - a.grossPaise);
  const grossPaise = byRoute.reduce((a, r) => a + r.grossPaise, 0);
  const refundsPaise = refundRows.reduce((a, r) => a + num(r.paise), 0);
  return {
    totals: { grossPaise, refundsPaise, netPaise: grossPaise - refundsPaise, bookings: byRoute.reduce((a, r) => a + r.bookings, 0) },
    byRoute,
    byDay,
    byUpi,
  };
}

/* ---------- occupancy ---------- */

export type OccupancyReport = {
  overall: number;
  byRoute: { name: string; percent: number; trips: number }[];
  byDay: { day: string; percent: number | null }[];
  byTrip: { tripId: number; departAt: Date; routeName: string; busCode: string; percent: number; seatsSold: number }[];
};

const pct = (sold: number, cap: number) => (cap > 0 ? Math.round((Math.min(sold, cap) / cap) * 100) : 0);

/** How full trips ran that left in the range (not cancelled, already left by `now`). */
export async function occupancyReport(range: Range, now: Date = new Date(), database: DbOrTx = appDb): Promise<OccupancyReport> {
  const b = rangeBounds(range);
  const end = b.end.getTime() < now.getTime() ? b.end : now;
  const tripRows = await database
    .select({ id: trips.id, departAt: trips.departAt, routeId: trips.routeId, busId: trips.busId, routeName: routes.name, busCode: buses.code })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(ne(trips.status, 'cancelled'), gte(trips.departAt, b.start), lte(trips.departAt, end)))
    .orderBy(desc(trips.departAt))
    .limit(5000);
  if (tripRows.length === 0) return { overall: 0, byRoute: [], byDay: daysOf(range).map((day) => ({ day, percent: null })), byTrip: [] };
  const busIds = [...new Set(tripRows.map((t) => t.busId))];
  const routeIds = [...new Set(tripRows.map((t) => t.routeId))];
  const tripIds = tripRows.map((t) => t.id);
  const [seatCounts, lastStops, sold] = await Promise.all([
    database.select({ busId: seats.busId, n: count() }).from(seats).where(inArray(seats.busId, busIds)).groupBy(seats.busId),
    database.select({ routeId: stops.routeId, last: sql<number>`max(${stops.seq})` }).from(stops).where(inArray(stops.routeId, routeIds)).groupBy(stops.routeId),
    database
      .select({ tripId: seatLegs.tripId, steps: sql<string>`coalesce(sum(${seatLegs.toSeq} - ${seatLegs.fromSeq}), 0)`, legs: count() })
      .from(seatLegs)
      .where(and(inArray(seatLegs.tripId, tripIds), eq(seatLegs.kind, 'booked')))
      .groupBy(seatLegs.tripId),
  ]);
  const seatsOf = new Map(seatCounts.map((s) => [s.busId, num(s.n)]));
  const stepsOf = new Map(lastStops.map((s) => [s.routeId, num(s.last)]));
  const soldOf = new Map(sold.map((s) => [s.tripId, { steps: num(s.steps), legs: num(s.legs) }]));
  const istKey = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

  let soldAll = 0;
  let capAll = 0;
  const routesAcc = new Map<number, { name: string; sold: number; cap: number; trips: number }>();
  const daysAcc = new Map<string, { sold: number; cap: number }>();
  const byTrip = tripRows.map((t) => {
    const cap = (seatsOf.get(t.busId) ?? 0) * (stepsOf.get(t.routeId) ?? 0);
    const s = soldOf.get(t.id) ?? { steps: 0, legs: 0 };
    soldAll += Math.min(s.steps, cap);
    capAll += cap;
    const r = routesAcc.get(t.routeId) ?? { name: t.routeName, sold: 0, cap: 0, trips: 0 };
    r.sold += Math.min(s.steps, cap);
    r.cap += cap;
    r.trips += 1;
    routesAcc.set(t.routeId, r);
    const key = istKey(t.departAt);
    const d = daysAcc.get(key) ?? { sold: 0, cap: 0 };
    d.sold += Math.min(s.steps, cap);
    d.cap += cap;
    daysAcc.set(key, d);
    return { tripId: t.id, departAt: t.departAt, routeName: t.routeName, busCode: t.busCode, percent: pct(s.steps, cap), seatsSold: s.legs };
  });
  return {
    overall: pct(soldAll, capAll),
    byRoute: [...routesAcc.values()].map((r) => ({ name: r.name, percent: pct(r.sold, r.cap), trips: r.trips })).sort((a, c) => c.percent - a.percent || a.name.localeCompare(c.name)),
    byDay: daysOf(range).map((day) => {
      const d = daysAcc.get(day);
      return { day, percent: d && d.cap > 0 ? pct(d.sold, d.cap) : null };
    }),
    byTrip,
  };
}

/* ---------- channels ---------- */

export type ChannelReportRow = { channel: 'admin' | 'team' | 'conductor'; viaAgent: number; fromEnquiry: number; bookings: number; grossPaise: number };

export async function channelReport(range: Range, database: DbOrTx = appDb): Promise<ChannelReportRow[]> {
  const rows = await database
    .select({
      channel: bookings.channel,
      n: count(),
      paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)`,
      viaAgent: sql<string>`coalesce(sum(case when ${bookings.agentId} is not null then 1 else 0 end), 0)`,
      fromEnquiry: sql<string>`coalesce(sum(case when ${bookings.enquiryId} is not null then 1 else 0 end), 0)`,
    })
    .from(bookings)
    .where(paidIn(range))
    .groupBy(bookings.channel);
  return (['admin', 'team', 'conductor'] as const).map((channel) => {
    const r = rows.find((x) => x.channel === channel);
    return { channel, viaAgent: num(r?.viaAgent), fromEnquiry: num(r?.fromEnquiry), bookings: num(r?.n), grossPaise: num(r?.paise) };
  });
}

/* ---------- agents ---------- */

export type AgentRankRow = { agentId: number; name: string; city: string; bookings: number; grossPaise: number; commissionPaise: number; cancelled: number };

/** Agents by takings of the bookings they referred, with their commission (earned less reversed) on those bookings. */
export async function agentRanking(range: Range, database: DbOrTx = appDb): Promise<AgentRankRow[]> {
  const where = and(paidIn(range), isNotNull(bookings.agentId));
  const [rows, comm] = await Promise.all([
    database
      .select({
        agentId: bookings.agentId,
        name: users.name,
        city: agentProfiles.city,
        n: count(),
        paise: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)`,
        cancelled: sql<string>`coalesce(sum(case when ${bookings.status} = 'cancelled' then 1 else 0 end), 0)`,
      })
      .from(bookings)
      .innerJoin(users, eq(users.id, bookings.agentId))
      .leftJoin(agentProfiles, eq(agentProfiles.userId, bookings.agentId))
      .where(where)
      .groupBy(bookings.agentId, users.name, agentProfiles.city),
    database
      .select({ agentId: commissionEntries.agentId, paise: sql<string>`coalesce(sum(${commissionEntries.amountPaise}), 0)` })
      .from(commissionEntries)
      .innerJoin(bookings, eq(bookings.id, commissionEntries.bookingId))
      .where(where)
      .groupBy(commissionEntries.agentId),
  ]);
  return rows
    .filter((r) => r.agentId !== null)
    .map((r) => ({
      agentId: r.agentId as number,
      name: r.name,
      city: r.city ?? '',
      bookings: num(r.n),
      grossPaise: num(r.paise),
      commissionPaise: num(comm.find((c) => c.agentId === r.agentId)?.paise),
      cancelled: num(r.cancelled),
    }))
    .sort((a, c) => c.grossPaise - a.grossPaise || c.bookings - a.bookings || a.name.localeCompare(c.name));
}

/* ---------- team response ---------- */

export type TeamResponse = { medianMin: number | null; p90Min: number | null; handled: number; waiting: number; byPerson: { name: string; handled: number; medianMin: number | null }[] };

/** Response times of enquiries that reached the team in the range, in whole minutes. */
export async function teamResponse(range: Range, database: DbOrTx = appDb): Promise<TeamResponse> {
  const b = rangeBounds(range);
  const reached = sql<Date>`(case when ${enquiries.route} = 'team' then ${enquiries.createdAt} else ${enquiries.teamAt} end)`;
  const rows = await database
    .select({ id: enquiries.id, reachedAt: reached, claimedAt: enquiries.claimedAt, claimerId: enquiries.claimedBy, claimerRole: users.role, claimerName: users.name })
    .from(enquiries)
    .leftJoin(users, eq(users.id, enquiries.claimedBy))
    .where(and(sql`${reached} >= ${b.start}`, sql`${reached} < ${b.end}`))
    .limit(20000);
  if (rows.length === 0) return { medianMin: null, p90Min: null, handled: 0, waiting: 0, byPerson: [] };
  const ids = rows.map((r) => r.id);
  // each staff author's first customer-thread message per enquiry
  const firsts = await database
    .select({ enquiryId: chatThreads.enquiryId, authorId: chatMessages.authorId, name: users.name, at: sql<Date>`min(${chatMessages.createdAt})` })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
    .innerJoin(users, eq(users.id, chatMessages.authorId))
    .where(and(inArray(chatThreads.enquiryId, ids), eq(chatThreads.kind, 'customer'), inArray(users.role, ['admin', 'team'])))
    .groupBy(chatThreads.enquiryId, chatMessages.authorId, users.name);

  const asDate = (v: unknown): Date | null => (v instanceof Date ? v : v ? new Date(String(v).replace(' ', 'T') + (String(v).endsWith('Z') ? '' : 'Z')) : null);
  const all: number[] = [];
  const people = new Map<string, number[]>();
  let waiting = 0;
  for (const r of rows) {
    const start = asDate(r.reachedAt);
    if (!start) continue;
    const options: { at: Date; name: string }[] = [];
    if (r.claimedAt && (r.claimerRole === 'admin' || r.claimerRole === 'team')) options.push({ at: r.claimedAt, name: r.claimerName ?? 'Someone' });
    for (const f of firsts.filter((x) => x.enquiryId === r.id)) {
      const at = asDate(f.at);
      if (at) options.push({ at, name: f.name });
    }
    if (options.length === 0) {
      waiting += 1;
      continue;
    }
    const first = options.sort((a, c) => a.at.getTime() - c.at.getTime())[0];
    const min = Math.max(0, Math.round((first.at.getTime() - start.getTime()) / 60_000));
    all.push(min);
    people.set(first.name, [...(people.get(first.name) ?? []), min]);
  }
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  return {
    medianMin: round(median(all)),
    p90Min: round(percentile(all, 90)),
    handled: all.length,
    waiting,
    byPerson: [...people.entries()]
      .map(([name, v]) => ({ name, handled: v.length, medianMin: round(median(v)) }))
      .sort((a, c) => c.handled - a.handled || (a.medianMin ?? 0) - (c.medianMin ?? 0)),
  };
}

/* ---------- cancellations ---------- */

export type CancellationsReport = {
  requested: number;
  approved: number;
  declined: number;
  refundedPaise: number;
  byReason: { reason: string; n: number }[];
  items: { code: string; requestedAt: Date; status: string; percent: number; quotedPaise: number; refundPaise: number; reason: string | null; refundedAt: Date | null }[];
};

export async function cancellationsReport(range: Range, database: DbOrTx = appDb): Promise<CancellationsReport> {
  const b = rangeBounds(range);
  const askedIn = and(gte(cancellations.requestedAt, b.start), lt(cancellations.requestedAt, b.end));
  const decidedIn = and(gte(cancellations.decidedAt, b.start), lt(cancellations.decidedAt, b.end));
  const [[asked], decided, [refunded], reasons, items] = await Promise.all([
    database.select({ n: count() }).from(cancellations).where(askedIn),
    database.select({ status: cancellations.status, n: count() }).from(cancellations).where(decidedIn).groupBy(cancellations.status),
    database
      .select({ paise: sql<string>`coalesce(sum(${cancellations.refundPaise}), 0)` })
      .from(cancellations)
      .where(and(eq(cancellations.status, 'refunded'), gte(cancellations.refundedAt, b.start), lt(cancellations.refundedAt, b.end))),
    database.select({ reason: cancellations.reason, n: count() }).from(cancellations).where(askedIn).groupBy(cancellations.reason),
    database
      .select({
        code: bookings.code,
        requestedAt: cancellations.requestedAt,
        status: cancellations.status,
        percent: cancellations.percent,
        quotedPaise: cancellations.quotedPaise,
        refundPaise: cancellations.refundPaise,
        reason: cancellations.reason,
        refundedAt: cancellations.refundedAt,
      })
      .from(cancellations)
      .innerJoin(bookings, eq(bookings.id, cancellations.bookingId))
      .where(askedIn)
      .orderBy(desc(cancellations.requestedAt))
      .limit(1000),
  ]);
  const of = (s: string[]) => decided.filter((d) => s.includes(d.status)).reduce((a, d) => a + num(d.n), 0);
  return {
    requested: num(asked?.n),
    approved: of(['approved', 'refunded']),
    declined: of(['declined']),
    refundedPaise: num(refunded?.paise),
    byReason: reasons.map((r) => ({ reason: r.reason ?? 'No reason given', n: num(r.n) })).sort((a, c) => c.n - a.n || a.reason.localeCompare(c.reason)),
    items,
  };
}
