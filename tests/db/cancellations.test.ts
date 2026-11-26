import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings, cancellations, seatLegSteps, seatLegs } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { BookingError, holdSeats } from '@/lib/server/holds';
import { approveCancellation, cancellationsWaitingCount, declineCancellation, listCancellations, recordRefund, requestCancellation } from '@/lib/server/cancellations';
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
async function sold(customerId: number | null, at: Date = NOW) {
  const res = await holdSeats(hold(w.tripId, [one('L1')], { paid: {} }), w.admin, at, db);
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
    const [row] = await listCancellations({ status: 'refunded' }, w.admin, db);
    expect(row.refundUtr).toBe('123456789012');
    expect(await listCancellations({}, meena, db)).toEqual([]);
  });
});
