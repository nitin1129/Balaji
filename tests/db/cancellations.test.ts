import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookingEvents, bookingPassengers, bookings, cancellations, seatLegSteps, seatLegs } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { BookingError, holdSeats } from '@/lib/server/holds';
import { formatPhone } from '@/lib/format';
import { approveCancellation, cancellationsWaitingCount, declineCancellation, getCancellation, listCancellations, recordRefund, requestCancellation } from '@/lib/server/cancellations';
import { NIGHT_BUS, NOW, addUser, hold, later, one, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* Cancellations (step 8 Task 1). Shares the test database: run this file alone
   (npx vitest run tests/db/cancellations.test.ts). The trip leaves Chennai at NIGHT_BUS, 33.5 h after NOW. */

let db: Db;
let w: World;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  w = await world(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function refused(p: Promise<unknown>): Promise<BookingError> {
  try {
    await p;
  } catch (error) {
    if (error instanceof BookingError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

/** A confirmed booking for L1, Chennai to Madurai, made for `customerId`. */
async function sold(customerId: number | null, at: Date = NOW, seat = 'L1') {
  const res = await holdSeats(hold(w.tripId, [one(seat)], { paid: {} }), w.admin, at, db);
  if (customerId) await db.update(bookings).set({ customerId }).where(eq(bookings.id, res.bookingId));
  const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
  return b;
}

describe('requestCancellation', () => {
  it('fixes the percent for the customer’s own booking', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const b = await sold(meena.id);
    // 72 h before boarding: 90 %
    const r = await requestCancellation(b.id, 'Plans changed', meena, later(-72 * 60, NIGHT_BUS), db);
    expect(r.percent).toBe(90);
    expect(r.refundPaise).toBe(Math.floor((b.totalPaise * 90) / 100 / 100) * 100);
    const [c] = await db.select().from(cancellations).where(eq(cancellations.id, r.id));
    expect(c.status).toBe('requested');
    expect(c.quotedPaise).toBe(r.refundPaise);
  });

  it('refuses someone else’s booking, a second ask, and a customer after boarding', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const other = await addUser(db, 'Other', 'customer');
    const b = await sold(meena.id);
    expect((await refused(requestCancellation(b.id, null, other, NOW, db))).message).toBe('We could not find that ticket.');
    await requestCancellation(b.id, null, meena, NOW, db);
    expect((await refused(requestCancellation(b.id, null, meena, NOW, db))).message).toMatch(/^Already asked/);

    // after boarding: the customer is refused, staff may ask at 0 % (a no-show)
    await db.delete(cancellations);
    expect((await refused(requestCancellation(b.id, null, meena, later(30, NIGHT_BUS), db))).message).toMatch(/can no longer be cancelled/);
    const r = await requestCancellation(b.id, null, w.team, later(30, NIGHT_BUS), db);
    expect(r.percent).toBe(0);
  });
});

describe('approve, decline, refund', () => {
  it('approve frees the seat, cancels the booking and keeps the percent asked at', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const b = await sold(meena.id);
    // asked at 48 h 1 min: 90 %; approved at 47 h 50 min: still 90 %
    const r = await requestCancellation(b.id, null, meena, later(-(48 * 60 + 1), NIGHT_BUS), db);
    expect(r.percent).toBe(90);
    await approveCancellation(r.id, {}, w.team, later(-(47 * 60 + 50), NIGHT_BUS), db);
    const [after] = await db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(after.status).toBe('cancelled');
    expect(await db.select().from(seatLegs).where(eq(seatLegs.bookingId, b.id))).toHaveLength(0);
    expect(await db.select().from(seatLegSteps).where(eq(seatLegSteps.tripId, w.tripId))).toHaveLength(0);
    const [c] = await db.select().from(cancellations).where(eq(cancellations.id, r.id));
    expect(c.status).toBe('approved');
    expect(c.percent).toBe(90);
    // the seat sells again
    await holdSeats(hold(w.tripId, [one('L1')]), w.admin, later(-(47 * 60), NIGHT_BUS), db);
  });

  it('a changed amount needs a note; decline needs a reason and keeps the ticket', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const b = await sold(meena.id);
    const r = await requestCancellation(b.id, null, meena, NOW, db);
    expect((await refused(approveCancellation(r.id, { refundPaise: 0 }, w.admin, NOW, db))).fields.note).toBeTruthy();
    expect((await refused(declineCancellation(r.id, '', w.admin, NOW, db))).fields.reason).toBeTruthy();
    await declineCancellation(r.id, 'Ticket was for a group, call us', w.admin, NOW, db);
    const [after] = await db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(after.status).toBe('confirmed');
  });

  it('records the refund, and counts what waits', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const b = await sold(meena.id);
    const r = await requestCancellation(b.id, null, meena, NOW, db);
    expect(await cancellationsWaitingCount(w.team, db)).toBe(1);
    await approveCancellation(r.id, {}, w.admin, NOW, db);
    expect(await cancellationsWaitingCount(w.team, db)).toBe(1);
    await recordRefund(r.id, { utr: '123456789012' }, w.team, NOW, db);
    expect(await cancellationsWaitingCount(w.team, db)).toBe(0);
    const { rows: [row] } = await listCancellations({ tab: 'done' }, w.admin, db);
    expect(row.refundUtr).toBe('123456789012');
    expect((await listCancellations({ tab: 'all' }, meena, db)).rows).toEqual([]);
  });
});

describe('the list and one cancellation', () => {
  /** Three cancellations on the night bus: L1 to decide, L2 approved (refund to pay), L3 declined. */
  async function three() {
    const meena = await addUser(db, 'Meena', 'customer');
    const b1 = await sold(meena.id, NOW, 'L1');
    const b2 = await sold(meena.id, NOW, 'L2');
    const b3 = await sold(meena.id, NOW, 'L3');
    const c1 = await requestCancellation(b1.id, 'Plans changed', meena, later(1), db);
    const c2 = await requestCancellation(b2.id, null, meena, later(2), db);
    const c3 = await requestCancellation(b3.id, null, meena, later(3), db);
    await approveCancellation(c2.id, {}, w.team, later(4), db);
    await declineCancellation(c3.id, 'Group ticket, call us', w.admin, later(5), db);
    return { meena, b1, b2, b3, c1, c2, c3 };
  }

  it('lists one tab at a time, with a count for every tab', async () => {
    const { b1, b2, c1, c2, c3 } = await three();
    const open = await listCancellations({}, w.team, db);
    expect(open.counts).toEqual({ requested: 1, approved: 1, done: 1, all: 3 });
    expect(open.total).toBe(1);
    expect(open.rows.map((r) => r.id)).toEqual([c1.id]);
    expect(open.rows[0]).toMatchObject({ code: b1.code, who: 'Meena R', seats: ['L1'], status: 'requested', reason: 'Plans changed' });
    expect((await listCancellations({ tab: 'approved' }, w.admin, db)).rows.map((r) => r.id)).toEqual([c2.id]);
    expect((await listCancellations({ tab: 'done' }, w.admin, db)).rows.map((r) => r.status)).toEqual(['declined']);
    // all: newest asked first
    expect((await listCancellations({ tab: 'all' }, w.admin, db)).rows.map((r) => r.id)).toEqual([c3.id, c2.id, c1.id]);

    // search narrows the counts too
    const byCode = await listCancellations({ tab: 'all', q: b2.code.toLowerCase() }, w.admin, db);
    expect(byCode.rows.map((r) => r.id)).toEqual([c2.id]);
    expect(byCode.counts).toEqual({ requested: 0, approved: 1, done: 0, all: 1 });
    expect((await listCancellations({ tab: 'all', q: 'meena' }, w.admin, db)).total).toBe(3);
    expect((await listCancellations({ tab: 'all', q: '98400' }, w.admin, db)).total).toBe(3);
    expect((await listCancellations({ tab: 'all', q: 'nobody' }, w.admin, db)).total).toBe(0);

    // the travel day is the India date at the boarding stop (the night bus boards 10 March, 21:30 IST)
    expect((await listCancellations({ tab: 'all', istDate: '2027-03-10' }, w.admin, db)).total).toBe(3);
    expect((await listCancellations({ tab: 'all', istDate: '2027-03-11' }, w.admin, db)).counts.all).toBe(0);

    // a page past the rows is empty, the total stays
    const far = await listCancellations({ tab: 'all', page: 2 }, w.admin, db);
    expect(far.rows).toEqual([]);
    expect(far.total).toBe(3);
  });

  it('shows nothing to a customer or an agent', async () => {
    const { meena } = await three();
    const agent = await addUser(db, 'Arun', 'agent');
    for (const viewer of [meena, agent]) {
      const r = await listCancellations({ tab: 'all' }, viewer, db);
      expect(r.rows).toEqual([]);
      expect(r.counts.all).toBe(0);
    }
  });

  it('never leaves the passenger blank: the account name, then the phone', async () => {
    const { b1 } = await three();
    await db.update(bookingPassengers).set({ name: ' ' }).where(eq(bookingPassengers.bookingId, b1.id));
    let [row] = (await listCancellations({}, w.admin, db)).rows;
    expect(row.who).toBe('Meena');
    expect(row.passenger).toBe('Meena');
    await db.update(bookings).set({ customerId: null }).where(eq(bookings.id, b1.id));
    [row] = (await listCancellations({}, w.admin, db)).rows;
    expect(row.who).toBe(formatPhone(b1.contactPhone));
  });

  it('reads one cancellation with its booking, money and what happened', async () => {
    const { b2, c2, meena } = await three();
    await recordRefund(c2.id, { utr: '123456789012' }, w.team, later(6), db);
    const d = await getCancellation(c2.id, w.admin, db);
    expect(d).not.toBeNull();
    expect(d!.row).toMatchObject({ id: c2.id, code: b2.code, status: 'refunded', refundUtr: '123456789012', refundedBy: w.team.name, decidedBy: w.team.name });
    expect(d!.booking.id).toBe(b2.id);
    expect(d!.booking.passengers[0].name).toBe('Meena R');
    expect(d!.reversal).toBeNull();
    const kinds = d!.timeline.map((e) => e.kind);
    expect(kinds.indexOf('cancel_requested')).toBeGreaterThan(-1);
    expect(kinds.indexOf('cancelled')).toBeGreaterThan(kinds.indexOf('cancel_requested'));
    expect(kinds.indexOf('refunded')).toBeGreaterThan(kinds.indexOf('cancelled'));
    // each step once: the booking's events already carry them
    expect(kinds.filter((k) => k === 'refunded')).toHaveLength(1);

    expect(await getCancellation(c2.id, meena, db)).toBeNull();
    expect(await getCancellation(999_999, w.admin, db)).toBeNull();
    expect(await getCancellation(-1, w.admin, db)).toBeNull();
  });

  it('fills in the steps an older cancellation has no event for', async () => {
    const { c3 } = await three();
    await db.delete(bookingEvents);
    const d = await getCancellation(c3.id, w.admin, db);
    expect(d!.timeline.map((e) => e.kind)).toEqual(['cancel_requested', 'cancel_declined']);
    expect(d!.timeline[1].text).toBe('Cancellation declined: Group ticket, call us');
  });
});
