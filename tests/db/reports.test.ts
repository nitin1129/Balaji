import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { holdSeats } from '@/lib/server/holds';
import { approveCancellation, recordRefund, requestCancellation } from '@/lib/server/cancellations';
import { cancellationsReport, channelReport, takingsReport } from '@/lib/server/reports';
import { NOW, hold, one, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* Reports (step 8 Task 2). Shares the test database: run this file alone
   (npx vitest run tests/db/reports.test.ts). NOW is 9 Mar 2027 in India. */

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

const DAY = { from: '2027-03-09', to: '2027-03-09' };

describe('takingsReport', () => {
  it('counts confirmed bookings by route, day and UPI, less refunds paid', async () => {
    const a = await holdSeats(hold(w.tripId, [one('L1')], { paid: {} }), w.admin, NOW, db);
    const b = await holdSeats(hold(w.tripId, [one('L2')], { paid: {} }), w.team, NOW, db);
    const [ra] = await db.select().from(bookings).where(eq(bookings.id, a.bookingId));
    const [rb] = await db.select().from(bookings).where(eq(bookings.id, b.bookingId));
    const c = await requestCancellation(ra.id, null, w.team, NOW, db);
    await approveCancellation(c.id, {}, w.admin, NOW, db);
    await recordRefund(c.id, {}, w.admin, NOW, db);

    const r = await takingsReport(DAY, db);
    expect(r.totals.bookings).toBe(2);
    expect(r.totals.grossPaise).toBe(ra.totalPaise + rb.totalPaise);
    expect(r.byDay).toEqual([{ day: '2027-03-09', grossPaise: ra.totalPaise + rb.totalPaise, refundsPaise: r.totals.refundsPaise }]);
    expect(r.totals.netPaise).toBe(r.totals.grossPaise - r.totals.refundsPaise);
    expect(r.byUpi).toEqual([{ upiId: null, vpa: 'Marked paid by staff', grossPaise: r.totals.grossPaise, bookings: 2 }]);
    expect(r.byRoute).toHaveLength(1);

    const ch = await channelReport(DAY, db);
    expect(ch.find((x) => x.channel === 'admin')?.bookings).toBe(1);
    expect(ch.find((x) => x.channel === 'team')?.bookings).toBe(1);

    const cx = await cancellationsReport(DAY, db);
    expect(cx.requested).toBe(1);
    expect(cx.approved).toBe(1);
  });

  it('is empty outside the range', async () => {
    await holdSeats(hold(w.tripId, [one('L1')], { paid: {} }), w.admin, NOW, db);
    const r = await takingsReport({ from: '2027-03-10', to: '2027-03-11' }, db);
    expect(r.totals.bookings).toBe(0);
    expect(r.byDay.map((d) => d.day)).toEqual(['2027-03-10', '2027-03-11']);
  });
});
