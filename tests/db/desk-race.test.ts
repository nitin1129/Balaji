import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { count } from 'drizzle-orm';
import { bookingItems, bookings, seatLegs } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { BookingError, holdSeats, type HoldResult } from '@/lib/server/holds';
import { getTripDesk } from '@/lib/server/desk';
import { routeErrors } from '@/components/staff/desk/errors';
import { NOW, hold, later, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* The owner's check: the ticket team and the trip's conductor press "Hold seats" on the same seat at
   the same moment, each from their own desk. The database lets exactly one have it; the other is told
   which seat went, that refusal lands on the seat's own row on the loser's desk, and the desk read
   again shows the seat as taken. */

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

/** The team's words, and the start of the conductor's (who is also told the free piece, to split the seat). */
const JUST_TAKEN = /^S1 was just taken for part of that trip\. /;

async function race(a: Promise<HoldResult>, b: Promise<HoldResult>) {
  const settled = await Promise.allSettled([a, b]);
  return {
    settled,
    won: settled.filter((r): r is PromiseFulfilledResult<HoldResult> => r.status === 'fulfilled'),
    lost: settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected'),
  };
}

async function rows(table: typeof bookings | typeof bookingItems | typeof seatLegs) {
  const [r] = await db.select({ n: count() }).from(table);
  return r.n;
}

describe('the team and the conductor on the same seat at the same moment', () => {
  it('gives S1 to exactly one when the parts overlap (team Chennai to Trichy, conductor Villupuram to Madurai)', async () => {
    const w = await world(db);
    const { won, lost } = await race(
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.team, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 3 }), w.ravi, NOW, db),
    );
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toBeInstanceOf(BookingError);
    expect((lost[0].reason as BookingError).message).toMatch(JUST_TAKEN);
    // nothing half-written by the loser
    expect(await rows(bookings)).toBe(1);
    expect(await rows(bookingItems)).toBe(1);
    expect(await rows(seatLegs)).toBe(1);
  });

  it('gives S1 to exactly one when both ask for the whole way, whichever arrives first', async () => {
    const w = await world(db);
    const { won, lost } = await race(
      holdSeats(hold(w.tripId, [one('S1')]), w.ravi, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db),
    );
    expect(won).toHaveLength(1);
    expect((lost[0].reason as BookingError).message).toMatch(JUST_TAKEN);
    expect(await rows(bookings)).toBe(1);
  });

  it('shows the loser the refusal on the S1 row, reads the desk again, and the map has S1 taken', async () => {
    const w = await world(db);
    const { settled } = await race(
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.team, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 3 }), w.ravi, NOW, db),
    );
    const loserIndex = settled.findIndex((r) => r.status === 'rejected');
    const loser = loserIndex === 0 ? w.team : w.ravi;
    const part = loserIndex === 0 ? { from: 0, to: 2 } : { from: 1, to: 3 };
    const reason = (settled[loserIndex] as PromiseRejectedResult).reason as BookingError;

    // what the desk does with the refusal while the seats are still being picked
    const routed = routeErrors(reason.fields, 'form', ['S1']);
    expect(routed.refresh).toBe(true);
    expect(routed.errors['seat.S1']).toMatch(JUST_TAKEN);
    expect(routed.errors.seats).toBeUndefined();

    // and the loser's desk, read again, no longer shows S1 free for that part (only the piece the
    // winner left, which the conductor may split and the team may send to the conductor)
    const desk = await getTripDesk(w.tripId, part.from, part.to, loser, later(1), db);
    const s1 = desk!.seats.find((s) => s.label === 'S1');
    expect(s1?.state).toBe('partly');
    expect(s1?.occupants).toHaveLength(1);
  });
});
