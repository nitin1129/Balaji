import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, asc, eq, sql } from 'drizzle-orm';
import { activityLog, bookingEvents, bookingItems, bookingPassengers, bookings, seatLegSteps, seatLegs, seatRequests, trips } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { BookingError, addSeatToHold, confirmBooking, holdSeats, seatTransaction, sweepExpired } from '@/lib/server/holds';
import { approveChoices, decideRequest, requestCount, requestsWaiting } from '@/lib/server/requests';
import { NIGHT_BUS, NOW, hold, later, one, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

/** What a call refused with. */
async function refused(p: Promise<unknown>): Promise<BookingError> {
  try {
    await p;
  } catch (error) {
    if (error instanceof BookingError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

/** A partly free seat sent to the conductor, with the free run the desk showed. */
const ask = (label: string, fromSeq: number, toSeq: number, passenger = 0) => ({ label, passenger, partly: { fromSeq, toSeq } });

/**
 * L3 sold Chennai to Trichy, then asked for by the team for Chennai to Madurai: a request on its free
 * run, Trichy to Madurai; the rest (Chennai to Trichy) needs a second seat.
 */
async function asked(w: World, at: Date = NOW) {
  await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 2, paid: {}, passengers: [{ name: 'Selvi', age: 50, gender: 'female' }] }), w.admin, at, db);
  const res = await holdSeats(hold(w.tripId, [ask('L3', 2, 3)]), w.team, at, db);
  const [r] = await db.select().from(seatRequests).where(eq(seatRequests.bookingId, res.bookingId));
  return { res, requestId: r.id };
}

async function legsOf(bookingId: number) {
  return db.select().from(seatLegs).where(eq(seatLegs.bookingId, bookingId)).orderBy(asc(seatLegs.id));
}

async function itemsOf(bookingId: number) {
  return db.select().from(bookingItems).where(eq(bookingItems.bookingId, bookingId)).orderBy(asc(bookingItems.id));
}

async function requestRow(id: number) {
  const [r] = await db.select().from(seatRequests).where(eq(seatRequests.id, id));
  return r;
}

async function bookingRow(id: number) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
  return b;
}

describe('requestsWaiting', () => {
  it('shows the trip’s conductor his requests at once, with the asked part, the free part and the rest', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    const cards = await requestsWaiting(w.ravi, later(1), db);
    expect(cards).toHaveLength(1);
    const c = cards[0];
    expect(c).toMatchObject({
      id: requestId,
      tripId: w.tripId,
      routeName: 'Chennai to Madurai',
      busCode: 'bus_101',
      seatLabel: 'L3',
      ask: { fromCity: 'Chennai', toCity: 'Madurai' },
      free: { fromCity: 'Trichy', toCity: 'Madurai' },
      remainder: [{ fromSeq: 0, toSeq: 2, fromCity: 'Chennai', toCity: 'Trichy' }],
      passenger: { name: 'Meena R', age: 30 },
      bookingCode: res.code,
      askedBy: { name: 'Asha', role: 'team' },
      escalated: false,
    });
    expect(c.departAt.getTime()).toBe(NIGHT_BUS.getTime());
    expect(c.createdAt.getTime()).toBe(NOW.getTime());
    expect(c.escalatesAt.getTime()).toBe(later(10).getTime());
    expect(c.expiresAt.getTime()).toBe(res.holdExpiresAt!.getTime());
    expect(await requestCount(w.ravi, later(1), db)).toBe(1);
  });

  it('shows a request to the team and the admin only once it escalates: 10 minutes when boarding is far off', async () => {
    const w = await world(db);
    await asked(w);
    expect(await requestsWaiting(w.team, later(9), db)).toEqual([]);
    expect(await requestsWaiting(w.admin, later(9), db)).toEqual([]);
    expect(await requestCount(w.team, later(9), db)).toBe(0);
    const team = await requestsWaiting(w.team, later(10), db);
    expect(team).toHaveLength(1);
    expect(team[0].escalated).toBe(true);
    expect(await requestsWaiting(w.admin, later(10), db)).toHaveLength(1);
    expect(await requestCount(w.team, later(10), db)).toBe(1);
  });

  it('escalates after 3 minutes when boarding is within 6 hours', async () => {
    const w = await world(db);
    const soon = new Date(NIGHT_BUS.getTime() - 4 * 60 * 60_000);
    await asked(w, soon);
    const at = (m: number) => new Date(soon.getTime() + m * 60_000);
    expect(await requestsWaiting(w.team, at(2), db)).toEqual([]);
    expect(await requestsWaiting(w.team, at(3), db)).toHaveLength(1);
  });

  it('shows nothing to a conductor of another trip, to agents or customers, and nothing once the hold has run out', async () => {
    const w = await world(db);
    await asked(w);
    expect(await requestsWaiting(w.kumar, later(1), db)).toEqual([]);
    expect(await requestCount(w.kumar, later(1), db)).toBe(0);
    expect(await requestsWaiting({ id: 999, role: 'agent', name: 'X', busId: null }, later(11), db)).toEqual([]);
    expect(await requestsWaiting({ id: 998, role: 'customer', name: 'Y', busId: null }, later(11), db)).toEqual([]);
    expect(await requestsWaiting(w.ravi, later(21), db)).toEqual([]);
    expect(await requestsWaiting(w.team, later(21), db)).toEqual([]);
  });

  it('lists the cards by boarding time', async () => {
    const w = await world(db);
    // an earlier trip of the same bus, asked for second
    const [t] = await db.insert(trips).values({ busId: w.busId, routeId: w.routeId, departAt: new Date(NIGHT_BUS.getTime() - 24 * 60 * 60_000), status: 'scheduled', conductorId: w.ravi.id });
    const early = Number(t.insertId);
    await asked(w);
    await holdSeats(hold(early, [one('S1')], { fromSeq: 1, toSeq: 3, paid: {} }), w.admin, NOW, db);
    await holdSeats(hold(early, [ask('S1', 0, 1)]), w.team, later(1), db);
    const cards = await requestsWaiting(w.ravi, later(2), db);
    expect(cards.map((c) => [c.tripId, c.seatLabel])).toEqual([
      [early, 'S1'],
      [w.tripId, 'L3'],
    ]);
  });
});

describe('decideRequest: approve', () => {
  it('holds the free run, holds the second seat on the rest for the same passenger at ₹0, and records it', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    const [requestLeg] = await legsOf(res.bookingId);
    const requestLegId = requestLeg.id;
    const out = await decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(2), db);
    expect(out.holdExpiresAt?.getTime()).toBe(res.holdExpiresAt!.getTime());

    const r = await requestRow(requestId);
    expect(r.status).toBe('approved');
    expect(r.decidedBy).toBe(w.ravi.id);
    expect(r.decidedAt?.getTime()).toBe(later(2).getTime());

    const legs = await legsOf(res.bookingId);
    expect(legs.map((l) => [l.kind, l.fromSeq, l.toSeq])).toEqual([
      ['hold', 2, 3],
      ['hold', 0, 2],
    ]);
    // the request leg was taken out and placed again as a hold (never updated in place)
    expect(legs[0].id).not.toBe(requestLegId);
    expect(legs[0].requestId).toBeNull();
    // approved 2 minutes in: the 20-minute hold already lasts past now + 10, so it is not shortened
    expect(legs.every((l) => l.expiresAt?.getTime() === res.holdExpiresAt!.getTime())).toBe(true);
    expect(legs[0].passengerId).toBe(legs[1].passengerId);
    const [steps] = await db.select({ n: sql<number>`count(*)` }).from(seatLegSteps).where(eq(seatLegSteps.tripId, w.tripId));
    // Selvi on L3 0→2 (2 steps), Meena L3 2→3 (1) and S5 0→2 (2)
    expect(Number(steps.n)).toBe(5);

    const items = await itemsOf(res.bookingId);
    expect(items.map((i) => [i.seatLabel, i.fromSeq, i.toSeq, i.farePaise, i.isExtra])).toEqual([
      ['L3', 2, 3, 80_000, false],
      ['S5', 0, 2, 0, true],
    ]);
    expect(items[0].passengerId).toBe(items[1].passengerId);
    const b = await bookingRow(res.bookingId);
    expect(b.status).toBe('held');
    expect(b.totalPaise).toBe(80_000);

    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, res.bookingId)).orderBy(asc(bookingEvents.id));
    expect(events.at(-1)).toMatchObject({ kind: 'request_approved', byUser: w.ravi.id });
    expect(events.at(-1)!.text).toContain('S5');
    const [log] = await db.select().from(activityLog).where(and(eq(activityLog.action, 'approve_request'), eq(activityLog.entityId, requestId)));
    expect(log.userId).toBe(w.ravi.id);

    // and now the payment is taken
    await confirmBooking(res.bookingId, {}, w.team, later(3), db);
    expect((await legsOf(res.bookingId)).map((l) => l.kind)).toEqual(['booked', 'booked']);
  });

  it('refuses a second seat that is not free for the rest, naming it, and writes nothing', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    await holdSeats(hold(w.tripId, [one('S5')], { fromSeq: 1, toSeq: 2, paid: {} }), w.admin, NOW, db);
    const err = await refused(decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(2), db));
    expect(err.message).toContain('S5');
    expect((await requestRow(requestId)).status).toBe('pending');
    expect((await legsOf(res.bookingId)).map((l) => l.kind)).toEqual(['request']);
    expect(await itemsOf(res.bookingId)).toHaveLength(1);
  });

  it('refuses an approval that leaves part of the way without a seat', async () => {
    const w = await world(db);
    const { requestId } = await asked(w);
    const none = await refused(decideRequest(requestId, { approve: true, extra: [] }, w.ravi, later(2), db));
    expect(none.message).toBe('Pick a seat for Chennai to Trichy too.');
    const short = await refused(decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 1 }] }, w.ravi, later(2), db));
    expect(short.message).toBe('Pick a seat for Villupuram to Trichy too.');
    expect((await requestRow(requestId)).status).toBe('pending');
  });

  it('refuses extra seats that overlap, run past the part, are quota seats for the team, or are more than two', async () => {
    const w = await world(db);
    const { requestId } = await asked(w);
    const overlap = await refused(
      decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }, { label: 'S6', fromSeq: 1, toSeq: 2 }] }, w.ravi, later(2), db),
    );
    expect(overlap.message).toContain('S6');
    const overFree = await refused(decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 3 }] }, w.ravi, later(2), db));
    expect(overFree.message).toContain('S5');
    const three = await refused(
      decideRequest(
        requestId,
        { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 1 }, { label: 'S6', fromSeq: 1, toSeq: 2 }, { label: 'S7', fromSeq: 1, toSeq: 2 }] },
        w.ravi,
        later(2),
        db,
      ),
    );
    expect(three.message).toBeTruthy();
    // S4 is a quota seat: the team (once it escalates) may not use it, the conductor may
    const quota = await refused(decideRequest(requestId, { approve: true, extra: [{ label: 'S4', fromSeq: 0, toSeq: 2 }] }, w.team, later(11), db));
    expect(quota.message).toContain('S4');
    await decideRequest(requestId, { approve: true, extra: [{ label: 'S4', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(11), db);
    expect((await requestRow(requestId)).status).toBe('approved');
  });

  it('takes one second seat for a rest in two pieces (before and after the free run)', async () => {
    const w = await world(db);
    // L3 sold Chennai to Villupuram and Trichy to Madurai: free only Villupuram to Trichy
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 2, toSeq: 3, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [ask('L3', 1, 2)]), w.team, NOW, db);
    const [r] = await db.select().from(seatRequests).where(eq(seatRequests.bookingId, res.bookingId));
    const [card] = await requestsWaiting(w.ravi, later(1), db);
    expect(card.remainder.map((p) => [p.fromCity, p.toCity])).toEqual([
      ['Chennai', 'Villupuram'],
      ['Trichy', 'Madurai'],
    ]);
    await decideRequest(
      r.id,
      { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 1 }, { label: 'S5', fromSeq: 2, toSeq: 3 }] },
      w.ravi,
      later(2),
      db,
    );
    const items = await itemsOf(res.bookingId);
    expect(items.map((i) => [i.seatLabel, i.fromSeq, i.toSeq, i.isExtra])).toEqual([
      ['L3', 1, 2, false],
      ['S5', 0, 1, true],
      ['S5', 2, 3, true],
    ]);
    await confirmBooking(res.bookingId, {}, w.team, later(3), db);
    expect((await bookingRow(res.bookingId)).status).toBe('confirmed');
  });
});

describe('decideRequest: approve, the hold and the rest of the way', () => {
  it('extends a hold about to run out to 10 minutes from the approval, legs and all', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    const out = await decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(19), db);
    expect(out.holdExpiresAt?.getTime()).toBe(later(29).getTime());
    const b = await bookingRow(res.bookingId);
    expect(b.holdExpiresAt?.getTime()).toBe(later(29).getTime());
    expect((await legsOf(res.bookingId)).every((l) => l.expiresAt?.getTime() === later(29).getTime())).toBe(true);
    const [event] = await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, res.bookingId), eq(bookingEvents.kind, 'request_approved')));
    expect(event.text).toContain('hold until');
    // the sweep at +21 leaves it live, and the payment is taken at +25
    await sweepExpired(later(21), db);
    expect((await bookingRow(res.bookingId)).status).toBe('held');
    await confirmBooking(res.bookingId, {}, w.team, later(25), db);
    expect((await bookingRow(res.bookingId)).status).toBe('confirmed');
  });

  it('keeps the steps the same: the free run is placed again with the same steps', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    const before = (await legsOf(res.bookingId))[0];
    const stepsOf = async (legId: number) => (await db.select().from(seatLegSteps).where(eq(seatLegSteps.legId, legId))).map((x) => x.step).sort();
    const beforeSteps = await stepsOf(before.id);
    await decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(2), db);
    const after = (await legsOf(res.bookingId)).find((l) => l.fromSeq === 2 && l.toSeq === 3)!;
    expect(after.id).not.toBe(before.id);
    expect(await stepsOf(after.id)).toEqual(beforeSteps);
    expect(await stepsOf(before.id)).toEqual([]);
  });

  it('approves with no extra seat when the rest of the way was covered while the request waited', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    const [p] = await db.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, res.bookingId));
    await addSeatToHold(res.bookingId, p.id, { label: 'S5', fromSeq: 0, toSeq: 2 }, w.team, later(1), db);
    const [card] = await requestsWaiting(w.ravi, later(2), db);
    expect(card.remainder).toEqual([]);
    expect(card.covered.map((c) => [c.label, c.fromSeq, c.toSeq])).toEqual([['S5', 0, 2]]);
    const choices = await approveChoices(requestId, w.ravi, later(2), db);
    expect(choices!.remainder).toEqual([]);
    expect(choices!.covered.map((c) => c.label)).toEqual(['S5']);
    await decideRequest(requestId, { approve: true, extra: [] }, w.ravi, later(2), db);
    expect((await requestRow(requestId)).status).toBe('approved');
    expect((await itemsOf(res.bookingId)).map((i) => i.seatLabel)).toEqual(['L3', 'S5']);
  });
});

describe('decideRequest: decline', () => {
  it('removes the request leg and that seat, keeps the booking on hold, and records it', async () => {
    const w = await world(db);
    // two passengers: Meena on S1, Guest B asked for L3
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 2, paid: {}, passengers: [{ name: 'Selvi', age: 50, gender: 'female' }] }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [one('S1', 0), ask('L3', 2, 3, 1)]), w.team, NOW, db);
    const [r] = await db.select().from(seatRequests).where(eq(seatRequests.bookingId, res.bookingId));
    await decideRequest(r.id, { approve: false, reason: '  Family on L3 from Trichy  ' }, w.ravi, later(2), db);

    const row = await requestRow(r.id);
    expect(row.status).toBe('declined');
    expect(row.reason).toBe('Family on L3 from Trichy');
    expect(row.decidedBy).toBe(w.ravi.id);
    const legs = await legsOf(res.bookingId);
    expect(legs.map((l) => [l.kind, l.fromSeq, l.toSeq])).toEqual([['hold', 0, 3]]);
    expect((await itemsOf(res.bookingId)).map((i) => i.seatLabel)).toEqual(['S1']);
    const b = await bookingRow(res.bookingId);
    expect(b.status).toBe('held');
    expect(b.totalPaise).toBe(50_000);
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, res.bookingId)).orderBy(asc(bookingEvents.id));
    expect(events.at(-1)).toMatchObject({ kind: 'request_declined', byUser: w.ravi.id });
    expect(events.at(-1)!.text).toContain('Family on L3 from Trichy');
    // the request leg's steps went too: L3 Trichy to Madurai can be sold again
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 2, toSeq: 3 }), w.admin, later(3), db);
  });
});

describe('decideRequest: who and when', () => {
  it('lets only one decide: the second reads "Already decided by Ravi"', async () => {
    const w = await world(db);
    const { res, requestId } = await asked(w);
    await decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(11), db);
    const again = await refused(decideRequest(requestId, { approve: true, extra: [{ label: 'S6', fromSeq: 0, toSeq: 2 }] }, w.team, later(12), db));
    expect(again.message).toContain('Already decided by Ravi');
    const decline = await refused(decideRequest(requestId, { approve: false }, w.admin, later(12), db));
    expect(decline.message).toContain('Already decided by Ravi');
    expect((await legsOf(res.bookingId)).map((l) => l.seatId)).toHaveLength(2);
  });

  it('gives exactly one outcome when the conductor approves and the team declines at the same moment', async () => {
    for (let round = 0; round < 3; round++) {
      await resetTestDb(db);
      const w = await world(db);
      const { res, requestId } = await asked(w);
      const [a, d] = await Promise.allSettled([
        decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(11), db),
        decideRequest(requestId, { approve: false }, w.team, later(11), db),
      ]);
      const wins = [a, d].filter((x) => x.status === 'fulfilled');
      expect(wins).toHaveLength(1);
      const lost = [a, d].find((x) => x.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason).toBeInstanceOf(BookingError);
      expect((lost.reason as BookingError).message).toMatch(/Already decided by (Ravi|Asha)/);
      const r = await requestRow(requestId);
      const legs = await legsOf(res.bookingId);
      if (r.status === 'approved') {
        expect(legs.map((l) => l.kind)).toEqual(['hold', 'hold']);
        expect(await itemsOf(res.bookingId)).toHaveLength(2);
      } else {
        expect(r.status).toBe('declined');
        expect(legs).toEqual([]);
        expect(await itemsOf(res.bookingId)).toEqual([]);
      }
    }
  }, 20_000);

  it('gives exactly one outcome when the conductor approves as the hold runs out', async () => {
    for (let round = 0; round < 3; round++) {
      await resetTestDb(db);
      const w = await world(db);
      const { res, requestId } = await asked(w);
      const [a] = await Promise.allSettled([
        decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(19), db),
        sweepExpired(later(21), db),
      ]);
      const r = await requestRow(requestId);
      const b = await bookingRow(res.bookingId);
      if (a.status === 'fulfilled') {
        // approved first: the hold was extended to +29, so the sweep at +21 leaves it live
        expect(r.status).toBe('approved');
        expect(b.status).toBe('held');
        expect(b.holdExpiresAt?.getTime()).toBe(later(29).getTime());
        expect((await legsOf(res.bookingId)).map((l) => l.kind)).toEqual(['hold', 'hold']);
      } else {
        expect((a.reason as BookingError).message).toContain('This hold has run out');
        expect(r.status).toBe('lapsed');
        expect(b.status).toBe('expired');
        expect(await legsOf(res.bookingId)).toEqual([]);
      }
    }
  }, 20_000);

  it('gives exactly one approval when the conductor and the team approve at the same moment', async () => {
    for (let round = 0; round < 3; round++) {
      await resetTestDb(db);
      const w = await world(db);
      const { res, requestId } = await asked(w);
      const [a, b] = await Promise.allSettled([
        decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(11), db),
        decideRequest(requestId, { approve: true, extra: [{ label: 'S6', fromSeq: 0, toSeq: 2 }] }, w.team, later(11), db),
      ]);
      expect([a, b].filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      const lost = [a, b].find((x) => x.status === 'rejected') as PromiseRejectedResult;
      expect((lost.reason as BookingError).message).toMatch(/Already decided by (Ravi|Asha)/);
      expect(await legsOf(res.bookingId)).toHaveLength(2);
      expect(await itemsOf(res.bookingId)).toHaveLength(2);
    }
  }, 20_000);

  it('refuses a request whose hold has run out, swept or not', async () => {
    const w = await world(db);
    const { requestId } = await asked(w);
    const late = await refused(decideRequest(requestId, { approve: true, extra: [{ label: 'S5', fromSeq: 0, toSeq: 2 }] }, w.ravi, later(21), db));
    expect(late.message).toContain('This hold has run out');
    await sweepExpired(later(21), db);
    const swept = await refused(decideRequest(requestId, { approve: false }, w.ravi, later(22), db));
    expect(swept.message).toContain('This hold has run out');
  });

  it('refuses a conductor of another trip, and the team before it escalates, telling them nothing', async () => {
    const w = await world(db);
    const { requestId } = await asked(w);
    // another trip's conductor learns nothing, not even that the request exists
    const kumar = await refused(decideRequest(requestId, { approve: false }, w.kumar, later(2), db));
    expect(kumar.message).toBe('We could not find that request.');
    const early = await refused(decideRequest(requestId, { approve: false }, w.team, later(2), db));
    expect(early.message).toContain('conductor');
    const agent = await refused(decideRequest(requestId, { approve: false }, { id: 999, role: 'agent', name: 'X', busId: null }, later(11), db));
    expect(agent.message).toBeTruthy();
    expect((await requestRow(requestId)).status).toBe('pending');
    const missing = await refused(decideRequest(987654, { approve: false }, w.ravi, later(2), db));
    expect(missing.message).toBe('We could not find that request.');
  });

  it('lets the team decide once it escalates', async () => {
    const w = await world(db);
    const { requestId } = await asked(w);
    await decideRequest(requestId, { approve: false }, w.team, later(10), db);
    expect((await requestRow(requestId)).decidedBy).toBe(w.team.id);
  });
});

describe('the conductor’s own partly free pick', () => {
  it('makes no request: he gives the passenger a second seat, one seat for a rest in two pieces too', async () => {
    const w = await world(db);
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 2, toSeq: 3, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(
      hold(w.tripId, [one('L3', 0, { fromSeq: 1, toSeq: 2 }), one('S5', 0, { fromSeq: 0, toSeq: 1 }), one('S5', 0, { fromSeq: 2, toSeq: 3 })], { paid: {} }),
      w.ravi,
      NOW,
      db,
    );
    expect(res.status).toBe('confirmed');
    expect(res.requests).toEqual([]);
    expect(await db.select().from(seatRequests)).toEqual([]);
    const items = await itemsOf(res.bookingId);
    expect(items.map((i) => [i.seatLabel, i.fromSeq, i.toSeq, i.isExtra])).toEqual([
      ['L3', 1, 2, false],
      ['S5', 0, 1, true],
      ['S5', 2, 3, true],
    ]);
  });

  it('still refuses one seat named twice for overlapping runs', async () => {
    const w = await world(db);
    const err = await refused(holdSeats(hold(w.tripId, [one('S5', 0, { fromSeq: 0, toSeq: 2 }), one('S5', 0, { fromSeq: 1, toSeq: 3 })]), w.ravi, NOW, db));
    expect(err.message).toContain('S5');
    const plain = await refused(holdSeats(hold(w.tripId, [one('S5', 0), one('S5', 1)]), w.team, NOW, db));
    expect(plain.message).toContain('S5 is in the list twice');
    // a third entry that overlaps the second (not the first) is refused too
    const third = await refused(
      holdSeats(hold(w.tripId, [one('S5', 0, { fromSeq: 0, toSeq: 1 }), one('S5', 0, { fromSeq: 2, toSeq: 3 }), one('S5', 0, { fromSeq: 1, toSeq: 3 })]), w.ravi, NOW, db),
    );
    expect(third.message).toContain('S5 is in the list twice');
  });

  it('waits at most 10 seconds for a lock inside a seat transaction', async () => {
    const wait = await seatTransaction(db, async (tx) => {
      const [rows] = (await tx.execute(sql`SELECT @@SESSION.innodb_lock_wait_timeout AS t`)) as unknown as [{ t: number }[]];
      return Number(rows[0].t);
    });
    expect(wait).toBe(10);
  });
});

describe('approveChoices', () => {
  it('gives the seats for the rest of the way, suggesting one free for all of it', async () => {
    const w = await world(db);
    const { requestId } = await asked(w);
    // S1 is taken Villupuram to Trichy: not free for the rest
    await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 2, paid: {} }), w.admin, NOW, db);
    const c = await approveChoices(requestId, w.ravi, later(1), db);
    expect(c).not.toBeNull();
    expect(c!.remainder.map((p) => [p.fromSeq, p.toSeq])).toEqual([[0, 2]]);
    const s1 = c!.seats.find((s) => s.label === 'S1')!;
    expect(s1.free).toEqual([false]);
    const l3 = c!.seats.find((s) => s.label === 'L3')!;
    expect(l3.free).toEqual([false]);
    expect(c!.seats.find((s) => s.label === 'S4')!.free).toEqual([true]);
    expect(c!.suggest).not.toBeNull();
    expect(c!.suggest).not.toBe('S1');
    // L3 is a lower berth: a lower berth free for all of it comes first
    expect(c!.suggest).toBe('L1');

    // the team, once it escalates, gets no quota seat
    const t = await approveChoices(requestId, w.team, later(11), db);
    expect(t!.seats.find((s) => s.label === 'S4')!.free).toEqual([false]);
    expect(await approveChoices(requestId, w.team, later(2), db)).toBeNull();
    expect(await approveChoices(requestId, w.kumar, later(2), db)).toBeNull();
  });
});
