import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { agentProfiles, bookings, cancellations, commissionEntries, commissionPayouts, routes, stops, trips, users } from '@/lib/db/schema';
import { bookingCommission, commissionTotals, lineState, type CommissionTotals, type LineState } from '@/lib/domain/commission';
import { cleanUtr } from '@/lib/domain/booking';
import { commissionFor, formatPaise, utrTail } from '@/lib/domain/upi';
import { istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { onConfirmed } from '@/lib/server/holds';
import { getSettings } from '@/lib/server/settings';
import { duplicateKey } from '@/lib/server/users';

/* The agent commission ledger (step 7). A confirmed booking an agent referred earns one `earned`
   entry: the rate snapshot (the agent's own rate, else the admin's default) on the booking total,
   rounded down to the paisa. A cancellation adds one `reversed` entry for the whole earned amount,
   whatever the refund. A payout pays every unpaid entry up to now in one record, net: refused when
   the net is ₹0 or less; a reversal after a payout carries into the next one as a negative.
   commission_entries comes last in the lock order. */

export class CommissionError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Not done');
    this.name = 'CommissionError';
  }
}
const fail = (field: string, message: string): never => {
  throw new CommissionError({ [field]: message });
};

/**
 * What is waiting for an agent, the one rule every figure uses (the agent's page, the admin's list,
 * the Pay out button and the payout itself): every entry not yet in a payout, earned less reversed.
 * Entries in a payout are what was already paid.
 */
const unpaidOf = (agentId?: number) => and(isNull(commissionEntries.payoutId), agentId === undefined ? undefined : eq(commissionEntries.agentId, agentId));

/** The agent's rate in basis points: their own, else the default setting. */
export async function rateFor(agentId: number, database: DbOrTx = appDb): Promise<number> {
  const [p] = await database.select({ bps: agentProfiles.commissionBps }).from(agentProfiles).where(eq(agentProfiles.userId, agentId)).limit(1);
  if (p && p.bps !== null && p.bps !== undefined) return p.bps;
  return (await getSettings(database)).agentCommissionBps;
}

/** onConfirmed: the agent's commission on a confirmed booking. 0 and no row without an agent or at 0 %. */
export async function earnCommission(bookingId: number, now: Date, tx: DbOrTx): Promise<number> {
  const [b] = await tx.select({ agentId: bookings.agentId, totalPaise: bookings.totalPaise, status: bookings.status, code: bookings.code }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!b || !b.agentId || b.status !== 'confirmed') return 0;
  const bps = await rateFor(b.agentId, tx);
  const amount = commissionFor(b.totalPaise, bps);
  if (amount <= 0) return 0;
  try {
    await tx.insert(commissionEntries).values({ agentId: b.agentId, bookingId, kind: 'earned', bps, amountPaise: amount, createdAt: now });
  } catch (error) {
    // already earned (the unique key): once per booking
    if (duplicateKey(error) !== null) return 0;
    throw error;
  }
  return amount;
}

/** The onConfirmed shape: (bookingId, tx). */
async function earnOnConfirm(bookingId: number, tx: DbOrTx): Promise<void> {
  const [b] = await tx.select({ at: bookings.confirmedAt }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  await earnCommission(bookingId, b?.at ?? new Date(), tx);
}
if (!onConfirmed.includes(earnOnConfirm)) onConfirmed.push(earnOnConfirm);

/**
 * A cancelled booking takes its commission back: one `reversed` entry for the whole earned amount.
 * Cancellations call it inside their transaction. Idempotent: returns 0 when nothing was earned or it
 * was reversed already; else the (negative) amount written.
 */
export async function reverseCommission(bookingId: number, actorId: number, now: Date, tx: DbOrTx): Promise<number> {
  const [earned] = await tx
    .select({ agentId: commissionEntries.agentId, bps: commissionEntries.bps, amountPaise: commissionEntries.amountPaise })
    .from(commissionEntries)
    .where(and(eq(commissionEntries.bookingId, bookingId), eq(commissionEntries.kind, 'earned')))
    .limit(1)
    .for('update');
  if (!earned) return 0;
  const [already] = await tx.select({ id: commissionEntries.id }).from(commissionEntries).where(and(eq(commissionEntries.bookingId, bookingId), eq(commissionEntries.kind, 'reversed'))).limit(1);
  if (already) return 0;
  try {
    await tx.insert(commissionEntries).values({ agentId: earned.agentId, bookingId, kind: 'reversed', bps: earned.bps, amountPaise: -earned.amountPaise, createdBy: actorId, createdAt: now });
  } catch (error) {
    if (duplicateKey(error) !== null) return 0;
    throw error;
  }
  return -earned.amountPaise;
}

export type CommissionSummary = {
  earnedPaise: number;
  pendingPaise: number;
  paidPaise: number;
  months: { month: string; bookings: number; earnedPaise: number; reversedPaise: number; paidPaise: number }[];
  entries: { at: Date; bookingCode: string; kind: 'earned' | 'reversed'; amountPaise: number; paid: boolean }[];
};

/** One agent's ledger: totals, the last 12 months (India time) and the entries, newest first. */
export async function commissionSummary(agentId: number, database: DbOrTx = appDb): Promise<CommissionSummary> {
  const [rows, payouts] = await Promise.all([
    database
      .select({ at: commissionEntries.createdAt, code: bookings.code, kind: commissionEntries.kind, amount: commissionEntries.amountPaise, payoutId: commissionEntries.payoutId })
      .from(commissionEntries)
      .innerJoin(bookings, eq(bookings.id, commissionEntries.bookingId))
      .where(eq(commissionEntries.agentId, agentId))
      .orderBy(desc(commissionEntries.createdAt), desc(commissionEntries.id)),
    database.select({ at: commissionPayouts.createdAt, amount: commissionPayouts.amountPaise }).from(commissionPayouts).where(eq(commissionPayouts.agentId, agentId)),
  ]);
  let earned = 0;
  let pending = 0;
  for (const r of rows) {
    earned += r.amount;
    if (r.payoutId === null) pending += r.amount;
  }
  const paid = payouts.reduce((s, p) => s + p.amount, 0);
  const months = new Map<string, CommissionSummary['months'][number]>();
  const monthOf = (d: Date) => istDateKey(d).slice(0, 7);
  const bucket = (m: string) => {
    if (!months.has(m)) months.set(m, { month: m, bookings: 0, earnedPaise: 0, reversedPaise: 0, paidPaise: 0 });
    return months.get(m)!;
  };
  for (const r of rows) {
    const m = bucket(monthOf(r.at));
    if (r.kind === 'earned') {
      m.bookings++;
      m.earnedPaise += r.amount;
    } else m.reversedPaise += r.amount;
  }
  for (const p of payouts) bucket(monthOf(p.at)).paidPaise += p.amount;
  return {
    earnedPaise: earned,
    pendingPaise: pending,
    paidPaise: paid,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12),
    entries: rows.slice(0, 200).map((r) => ({ at: r.at, bookingCode: r.code, kind: r.kind, amountPaise: r.amount, paid: r.payoutId !== null })),
  };
}

/** Unpaid commission per agent (net), for the admin's lists. */
export async function pendingByAgent(database: DbOrTx = appDb): Promise<Map<number, number>> {
  const rows = await database
    .select({ agentId: commissionEntries.agentId, total: sql<string>`coalesce(sum(${commissionEntries.amountPaise}), 0)` })
    .from(commissionEntries)
    .where(unpaidOf())
    .groupBy(commissionEntries.agentId);
  return new Map(rows.map((r) => [r.agentId, Number(r.total)]));
}

export type AgentLedgerRow = { agentId: number; name: string; phone: string | null; pendingPaise: number; paidPaise: number; lastPayoutAt: Date | null; entries: number };

/** Every agent with any commission, for the payouts page: what is waiting, what was paid. */
export async function agentLedgers(database: DbOrTx = appDb): Promise<AgentLedgerRow[]> {
  const [pending, paid, counts] = await Promise.all([
    pendingByAgent(database),
    database
      .select({ agentId: commissionPayouts.agentId, total: sql<string>`coalesce(sum(${commissionPayouts.amountPaise}), 0)`, last: sql<Date | string | null>`max(${commissionPayouts.createdAt})` })
      .from(commissionPayouts)
      .groupBy(commissionPayouts.agentId),
    database
      .select({ agentId: commissionEntries.agentId, n: sql<string>`count(*)` })
      .from(commissionEntries)
      .where(unpaidOf())
      .groupBy(commissionEntries.agentId),
  ]);
  const ids = [...new Set([...pending.keys(), ...paid.map((p) => p.agentId)])];
  if (ids.length === 0) return [];
  const people = await database.select({ id: users.id, name: users.name, phone: users.phone }).from(users).where(inArray(users.id, ids));
  const paidOf = new Map(paid.map((p) => [p.agentId, p]));
  const countOf = new Map(counts.map((c) => [c.agentId, Number(c.n)]));
  return people
    .map((u) => {
      const p = paidOf.get(u.id);
      const last = p?.last ? new Date(typeof p.last === 'string' ? `${p.last.replace(' ', 'T')}Z` : p.last) : null;
      return { agentId: u.id, name: u.name, phone: u.phone, pendingPaise: pending.get(u.id) ?? 0, paidPaise: Number(p?.total ?? 0), lastPayoutAt: last, entries: countOf.get(u.id) ?? 0 };
    })
    .sort((a, b) => b.pendingPaise - a.pendingPaise || a.name.localeCompare(b.name));
}

/** The unpaid entries a payout would cover, oldest first. */
export async function unpaidEntries(agentId: number, database: DbOrTx = appDb) {
  return database
    .select({ id: commissionEntries.id, at: commissionEntries.createdAt, code: bookings.code, kind: commissionEntries.kind, amountPaise: commissionEntries.amountPaise })
    .from(commissionEntries)
    .innerJoin(bookings, eq(bookings.id, commissionEntries.bookingId))
    .where(unpaidOf(agentId))
    .orderBy(asc(commissionEntries.createdAt), asc(commissionEntries.id));
}

/** Pay an agent every unpaid entry up to now, net. Admin only (the action checks). */
export async function payOut(agentId: number, input: { utr?: string; note?: string; expectPaise?: number }, actorId: number, now: Date = new Date(), database: DbOrTx = appDb): Promise<{ payoutId: number; amountPaise: number }> {
  const u = cleanUtr(input?.utr ?? null);
  if (!u.ok) fail('utr', u.error);
  const utr = u.ok ? u.utr : null;
  const note = typeof input?.note === 'string' ? input.note.replace(/\s+/g, ' ').trim().slice(0, 300) || null : null;
  return database.transaction(async (tx) => {
    const [agent] = await tx.select({ role: users.role }).from(users).where(eq(users.id, agentId)).limit(1);
    if (!agent || agent.role !== 'agent') fail('form', 'We could not find that agent.');
    const due = await tx
      .select({ id: commissionEntries.id, amount: commissionEntries.amountPaise })
      .from(commissionEntries)
      .where(unpaidOf(agentId))
      .for('update');
    const net = due.reduce((s, e) => s + e.amount, 0);
    if (net <= 0) fail('form', net === 0 ? 'Nothing to pay: no commission is waiting.' : 'Nothing to pay: reversals are more than what is waiting. It carries into the next payout.');
    // the admin pays what they were shown: a booking confirmed or cancelled since changes it
    const expect = input?.expectPaise;
    if (typeof expect === 'number' && expect !== net) fail('form', `What is waiting changed to ${formatPaise(net)} since this page loaded. Check the entries and pay again.`);
    const [res] = await tx.insert(commissionPayouts).values({ agentId, amountPaise: net, utr, note, paidBy: actorId, createdAt: now });
    const payoutId = Number(res.insertId);
    await tx.update(commissionEntries).set({ payoutId }).where(inArray(commissionEntries.id, due.map((e) => e.id)));
    await logActivity(actorId, 'commission_payout', 'user', agentId, { payoutId, amountPaise: net, entries: due.length, utrLast4: utrTail(utr) }, tx);
    return { payoutId, amountPaise: net };
  });
}

/** An agent's payouts, newest first. */
export async function payoutsFor(agentId: number, database: DbOrTx = appDb) {
  return database
    .select({ id: commissionPayouts.id, at: commissionPayouts.createdAt, amountPaise: commissionPayouts.amountPaise, utr: commissionPayouts.utr, note: commissionPayouts.note })
    .from(commissionPayouts)
    .where(eq(commissionPayouts.agentId, agentId))
    .orderBy(desc(commissionPayouts.createdAt), desc(commissionPayouts.id))
    .limit(50);
}

export type CommissionLine = {
  bookingId: number;
  code: string;
  trip: { routeName: string; fromCity: string; toCity: string; departAt: Date };
  totalPaise: number;
  bps: number;
  /** total × rate, rounded down to the paisa. */
  formulaPaise: number;
  /** What the ledger holds: what counts and what is shown. */
  earnedPaise: number;
  matches: boolean;
  earnedAt: Date;
  state: LineState;
  /** The payout the earned entry went out in. */
  earnedPayout: { id: number; at: Date } | null;
  reversal: { amountPaise: number; at: Date; payout: { id: number; at: Date } | null; cancellation: { id: number; status: string; requestedAt: Date } | null } | null;
};

export type CommissionBreakdown = { totals: CommissionTotals; lines: CommissionLine[] };

const lineFrom = alias(stops, 'cm_from_stop');
const lineTo = alias(stops, 'cm_to_stop');

/**
 * One agent's commission, booking by booking, from the ledger (the source of truth): the fare total,
 * the rate snapshot, the formula and the stored amount, and whether it was earned, paid (with the
 * payout) or reversed (with the cancellation). The totals come from the same entries and the payouts.
 */
export async function commissionBreakdown(agentId: number, database: DbOrTx = appDb): Promise<CommissionBreakdown> {
  const [rows, payouts] = await Promise.all([
    database
      .select({
        bookingId: commissionEntries.bookingId,
        kind: commissionEntries.kind,
        bps: commissionEntries.bps,
        amountPaise: commissionEntries.amountPaise,
        payoutId: commissionEntries.payoutId,
        at: commissionEntries.createdAt,
        code: bookings.code,
        totalPaise: bookings.totalPaise,
        departAt: trips.departAt,
        routeName: routes.name,
        fromCity: lineFrom.city,
        toCity: lineTo.city,
        cancellationId: cancellations.id,
        cancellationStatus: cancellations.status,
        cancellationAt: cancellations.requestedAt,
      })
      .from(commissionEntries)
      .innerJoin(bookings, eq(bookings.id, commissionEntries.bookingId))
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .innerJoin(lineFrom, and(eq(lineFrom.routeId, trips.routeId), eq(lineFrom.seq, bookings.fromSeq)))
      .innerJoin(lineTo, and(eq(lineTo.routeId, trips.routeId), eq(lineTo.seq, bookings.toSeq)))
      .leftJoin(cancellations, eq(cancellations.bookingId, commissionEntries.bookingId))
      .where(eq(commissionEntries.agentId, agentId))
      .orderBy(desc(commissionEntries.createdAt), desc(commissionEntries.id)),
    database.select({ id: commissionPayouts.id, at: commissionPayouts.createdAt, amountPaise: commissionPayouts.amountPaise }).from(commissionPayouts).where(eq(commissionPayouts.agentId, agentId)),
  ]);
  const payoutOf = new Map(payouts.map((p) => [p.id, { id: p.id, at: p.at }]));
  const totals = commissionTotals(rows, payouts);
  const byBooking = new Map<number, { earned?: (typeof rows)[number]; reversed?: (typeof rows)[number] }>();
  for (const r of rows) {
    const b = byBooking.get(r.bookingId) ?? {};
    if (r.kind === 'earned') b.earned = r;
    else b.reversed = r;
    byBooking.set(r.bookingId, b);
  }
  const lines: CommissionLine[] = [];
  for (const { earned, reversed } of byBooking.values()) {
    const base = earned ?? reversed;
    if (!base) continue;
    const stored = earned?.amountPaise ?? -(reversed?.amountPaise ?? 0);
    const f = bookingCommission(base.totalPaise, base.bps, stored);
    const earnedPayout = earned?.payoutId ? (payoutOf.get(earned.payoutId) ?? null) : null;
    lines.push({
      bookingId: base.bookingId,
      code: base.code,
      trip: { routeName: base.routeName, fromCity: base.fromCity, toCity: base.toCity, departAt: base.departAt },
      totalPaise: base.totalPaise,
      bps: base.bps,
      formulaPaise: f.formulaPaise,
      earnedPaise: f.shownPaise,
      matches: f.matches,
      earnedAt: earned?.at ?? base.at,
      state: lineState({ reversed: Boolean(reversed), earnedPaid: earnedPayout !== null }),
      earnedPayout,
      reversal: reversed
        ? {
            amountPaise: reversed.amountPaise,
            at: reversed.at,
            payout: reversed.payoutId ? (payoutOf.get(reversed.payoutId) ?? null) : null,
            cancellation: base.cancellationId ? { id: base.cancellationId, status: base.cancellationStatus ?? 'requested', requestedAt: base.cancellationAt ?? reversed.at } : null,
          }
        : null,
    });
  }
  lines.sort((a, b) => b.earnedAt.getTime() - a.earnedAt.getTime() || b.bookingId - a.bookingId);
  return { totals, lines: lines.slice(0, 300) };
}
