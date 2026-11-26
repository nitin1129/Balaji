import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  activityLog,
  bookingEvents,
  bookingItems,
  bookingPassengers,
  bookings,
  buses,
  fares,
  routes,
  seatLegSteps,
  seatLegs,
  seatRequests,
  seats,
  stops,
  surcharges,
  trips,
  users,
} from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import { legSteps } from '@/lib/domain/booking';
import { parseActivityData } from '@/lib/server/activity';
import {
  BookingError,
  addSeatToHold,
  confirmBooking,
  holdSeats,
  lockTripForSeats,
  placeLeg,
  releaseHold,
  seatTransaction,
  sweepExpired,
  type HoldInput,
  type HoldResult,
} from '@/lib/server/holds';
import { createEnquiry } from '@/lib/server/enquiries';
import { saveSettings } from '@/lib/server/settings';
import { duplicateKey } from '@/lib/server/users';
import { ScheduleError, cancelTrip } from '@/lib/server/trips';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const MIN = 60_000;
/** Noon in India on Tue 9 Mar 2027: well after the real clock, so cancelTrip (which reads the clock) sees the trip ahead. */
const NOW = new Date('2027-03-09T06:30:00Z');
/** 21:30 in India on Wed 10 Mar 2027. */
const NIGHT_BUS = new Date('2027-03-10T16:00:00Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MIN);

type World = {
  busId: number;
  routeId: number;
  tripId: number;
  admin: SessionUser;
  team: SessionUser;
  ravi: SessionUser;
  kumar: SessionUser;
};

async function addUser(name: string, role: SessionUser['role']): Promise<SessionUser> {
  const [res] = await db.insert(users).values({ role, name, status: 'active' });
  return { id: Number(res.insertId), role, name, busId: null };
}

/** Chennai 0, Villupuram 2 h 30, Trichy 5 h 30, Madurai 8 h; seater ₹500, berths ₹800 / ₹700 for the whole way. */
async function world(): Promise<World> {
  const [b] = await db.insert(buses).values({ code: 'bus_101', name: 'Night Rider', amenities: [], isAc: true, busType: 'seater_sleeper', seatPattern: '2+1' });
  const busId = Number(b.insertId);
  await db.insert(seats).values([
    { busId, label: 'L1', kind: 'sleeper', deck: 'lower', row: 0, col: 0 },
    { busId, label: 'L2', kind: 'sleeper', deck: 'lower', row: 2, col: 0 },
    { busId, label: 'L3', kind: 'sleeper', deck: 'lower', row: 4, col: 0 },
    { busId, label: 'U1', kind: 'sleeper', deck: 'upper', row: 0, col: 0 },
    { busId, label: 'S1', kind: 'seater', deck: 'lower', row: 0, col: 2 },
    { busId, label: 'S2', kind: 'seater', deck: 'lower', row: 0, col: 3 },
    { busId, label: 'S3', kind: 'seater', deck: 'lower', row: 1, col: 2 },
    { busId, label: 'S4', kind: 'seater', deck: 'lower', row: 1, col: 3, isQuota: true },
    { busId, label: 'S5', kind: 'seater', deck: 'lower', row: 2, col: 2 },
    { busId, label: 'S6', kind: 'seater', deck: 'lower', row: 2, col: 3 },
    { busId, label: 'S7', kind: 'seater', deck: 'lower', row: 3, col: 2 },
    { busId, label: 'S8', kind: 'seater', deck: 'lower', row: 3, col: 3 },
  ]);
  const [r] = await db.insert(routes).values({ name: 'Chennai to Madurai' });
  const routeId = Number(r.insertId);
  await db.insert(stops).values([
    { routeId, seq: 0, city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
    { routeId, seq: 1, city: 'Villupuram', point: 'New bus stand', minutesFromStart: 150 },
    { routeId, seq: 2, city: 'Trichy', point: 'Central bus stand', minutesFromStart: 330 },
    { routeId, seq: 3, city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 480 },
  ]);
  await db.insert(fares).values([
    { routeId, fromSeq: 0, toSeq: 3, seatClass: 'seater', amountPaise: 50_000 },
    { routeId, fromSeq: 0, toSeq: 3, seatClass: 'sleeper_lower', amountPaise: 80_000 },
    { routeId, fromSeq: 0, toSeq: 3, seatClass: 'sleeper_upper', amountPaise: 70_000 },
  ]);
  const admin = await addUser('Owner', 'admin');
  const team = await addUser('Asha', 'team');
  const ravi = await addUser('Ravi', 'conductor');
  const kumar = await addUser('Kumar', 'conductor');
  const [t] = await db.insert(trips).values({ busId, routeId, departAt: NIGHT_BUS, status: 'scheduled', conductorId: ravi.id });
  return { busId, routeId, tripId: Number(t.insertId), admin, team, ravi, kumar };
}

const person = (name = 'Meena R', age: number | string = 34, gender = 'female') => ({ name, age, gender });

function hold(tripId: number, seatList: HoldInput['seats'], over: Partial<HoldInput> = {}): HoldInput {
  const count = Math.max(...seatList.map((s) => s.passenger)) + 1;
  return {
    tripId,
    fromSeq: 0,
    toSeq: 3,
    passengers: Array.from({ length: count }, (_, i) => person(i === 0 ? 'Meena R' : `Guest ${'ABCDEFGHIJK'[i]}`, 30 + i, i % 2 ? 'male' : 'female')),
    seats: seatList,
    phone: '+91 98400 12345',
    email: ' Meena@Example.com ',
    ...over,
  };
}

const one = (label: string, passenger = 0, part?: { fromSeq: number; toSeq: number }) => ({ label, passenger, ...part });
/** A partly free seat sent to the conductor, with the free run the desk showed. */
const ask = (label: string, fromSeq: number, toSeq: number, passenger = 0) => ({ label, passenger, partly: { fromSeq, toSeq } });

/** What a booking call refused with. */
async function refused(p: Promise<unknown>): Promise<BookingError> {
  try {
    await p;
  } catch (error) {
    if (error instanceof BookingError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

async function seatId(label: string) {
  const [s] = await db.select({ id: seats.id }).from(seats).where(eq(seats.label, label));
  return s.id;
}

async function legsOf(bookingId: number) {
  return db.select().from(seatLegs).where(eq(seatLegs.bookingId, bookingId)).orderBy(asc(seatLegs.id));
}

async function stepsOf(legIds: number[]) {
  return legIds.length ? db.select().from(seatLegSteps).where(inArray(seatLegSteps.legId, legIds)) : [];
}

async function count(table: typeof bookings | typeof seatLegs | typeof seatLegSteps | typeof bookingPassengers | typeof bookingItems | typeof seatRequests) {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(table);
  return Number(row.n);
}

describe('holdSeats', () => {
  it('holds two seats: a held booking, hold legs until now + the hold time, their steps, an event and a log line', async () => {
    const w = await world();
    await saveSettings({ holdMinutes: 30 }, w.admin.id, db);
    const res = await holdSeats(hold(w.tripId, [one('S1', 0), one('L1', 1)]), w.team, NOW, db);

    expect(res.status).toBe('held');
    expect(res.code).toMatch(/^BR-[2-9A-HJ-NP-Z]{6}$/);
    expect(res.holdExpiresAt?.getTime()).toBe(later(30).getTime());
    expect(res.requests).toEqual([]);

    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.status).toBe('held');
    expect(b.channel).toBe('team');
    expect(b.bookedBy).toBe(w.team.id);
    expect(b.tripId).toBe(w.tripId);
    expect([b.fromSeq, b.toSeq]).toEqual([0, 3]);
    expect(b.contactPhone).toBe('9840012345');
    expect(b.email).toBe('meena@example.com');
    expect(b.totalPaise).toBe(130_000);
    expect(b.ticketToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(b.holdExpiresAt?.getTime()).toBe(later(30).getTime());
    expect(b.confirmedAt).toBeNull();

    const people = await db.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, b.id)).orderBy(asc(bookingPassengers.sort));
    expect(people.map((p) => [p.name, p.age, p.gender])).toEqual([
      ['Meena R', 30, 'female'],
      ['Guest B', 31, 'male'],
    ]);
    const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, b.id)).orderBy(asc(bookingItems.id));
    expect(items.map((i) => [i.seatLabel, i.seatClass, i.fromSeq, i.toSeq, i.farePaise, i.isExtra, i.isQuota])).toEqual([
      ['S1', 'seater', 0, 3, 50_000, false, false],
      ['L1', 'sleeper_lower', 0, 3, 80_000, false, false],
    ]);
    expect(items[1].passengerId).toBe(people[1].id);

    const legs = await legsOf(b.id);
    expect(legs).toHaveLength(2);
    for (const l of legs) {
      expect(l.kind).toBe('hold');
      expect(l.expiresAt?.getTime()).toBe(later(30).getTime());
      expect([l.fromSeq, l.toSeq]).toEqual([0, 3]);
      expect(l.createdBy).toBe(w.team.id);
    }
    const steps = await stepsOf(legs.map((l) => l.id));
    expect(steps).toHaveLength(6);
    expect(steps.filter((s) => s.seatId === legs[0].seatId).map((s) => s.step).sort()).toEqual([0, 1, 2]);

    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events.map((e) => [e.kind, e.byUser])).toEqual([['held', w.team.id]]);
    const log = await db.select().from(activityLog).where(eq(activityLog.action, 'hold_seats'));
    expect(log).toHaveLength(1);
    expect(log[0].entityId).toBe(b.id);
    expect(parseActivityData(log[0].data)).toMatchObject({ code: res.code, tripId: w.tripId, seats: ['S1', 'L1'], totalPaise: 130_000 });
  });

  it('works prices out on the server, whatever the client sends', async () => {
    const w = await world();
    const sneaky = { ...hold(w.tripId, [one('S1')]), totalPaise: 1, farePaise: 1 } as HoldInput;
    const res = await holdSeats(sneaky, w.team, NOW, db);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.totalPaise).toBe(50_000);
  });

  /** Two holds at the same moment, each on its own pooled connection and in its own transaction. */
  async function race(first: Promise<HoldResult>, second: Promise<HoldResult>) {
    const settled = await Promise.allSettled([first, second]);
    const won = settled.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<HoldResult>[];
    const lost = settled.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    return { won, lost };
  }

  /** Nothing half-written by a race's loser: one booking, one seat, its steps. */
  async function oneBookingLeft(steps: number) {
    expect(await count(bookings)).toBe(1);
    expect(await count(bookingPassengers)).toBe(1);
    expect(await count(bookingItems)).toBe(1);
    expect(await count(seatLegs)).toBe(1);
    expect(await count(seatLegSteps)).toBe(steps);
    expect(await count(seatRequests)).toBe(0);
  }

  it('holds S1 for exactly one of two staff holding Chennai to Trichy and Villupuram to Madurai at the same moment', async () => {
    const w = await world();
    const { won, lost } = await race(
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.team, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 3 }), w.admin, NOW, db),
    );
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toBeInstanceOf(BookingError);
    expect((lost[0].reason as BookingError).message).toBe('S1 was just taken for part of that trip. Pick another seat.');
    await oneBookingLeft(2);
  });

  it('holds S1 for exactly one of two staff holding the same part at the same moment: the other reads "S1 was just taken"', async () => {
    const w = await world();
    const { won, lost } = await race(
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.team, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.admin, NOW, db),
    );
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0].reason as BookingError).message).toBe('S1 was just taken for part of that trip. Pick another seat.');
    await oneBookingLeft(2);
  });

  it('holds S1 for exactly one of two team members whose crossing parts arrive the other way round', async () => {
    const w = await world();
    const { won, lost } = await race(
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 3 }), w.team, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.team, NOW, db),
    );
    expect(won).toHaveLength(1);
    expect((lost[0].reason as BookingError).message).toBe('S1 was just taken for part of that trip. Pick another seat.');
    await oneBookingLeft(2);
  });

  it('sells S1 to exactly one of two staff booking crossing parts with payment at the same moment', async () => {
    const w = await world();
    const { won, lost } = await race(
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2, paid: {} }), w.team, NOW, db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 3, paid: {} }), w.admin, NOW, db),
    );
    expect(won).toHaveLength(1);
    expect((lost[0].reason as BookingError).message).toContain('S1');
    await oneBookingLeft(2);
  });

  it('sends a partly free seat to the conductor only when the desk sent the free run it showed, and that run still holds', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    // not sent as partly: the seat changed under a desk that showed it free
    expect((await refused(holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db))).message).toBe('S2 was just taken for part of that trip. Pick another seat.');
    // sent with the run the desk showed, which still holds: a request
    const res = await holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db);
    expect(res.requests).toEqual([{ label: 'S2', freeFromCity: 'Villupuram', freeToCity: 'Madurai' }]);
    expect(await count(seatRequests)).toBe(1);
  });

  it('refuses a partly free seat whose free run shrank while staff were picking', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    // the desk showed S2 free Villupuram to Madurai; meanwhile Trichy to Madurai went too
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 2, toSeq: 3, paid: {} }), w.admin, NOW, db);
    expect((await refused(holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db))).message).toBe('S2 changed while you were picking. Pick again.');
    expect(await count(seatRequests)).toBe(0);
  });

  it('holds a seat sent as partly that has since become free for the whole part, with no request', async () => {
    const w = await world();
    const res = await holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db);
    expect(res.requests).toEqual([]);
    expect((await legsOf(res.bookingId)).map((l) => [l.kind, l.fromSeq, l.toSeq])).toEqual([['hold', 0, 3]]);
  });

  it('lets an enquiry be sent and that customer’s enquiry be held at the same moment (people locked before the trip)', async () => {
    const w = await world();
    const priya = await addUser('Priya', 'customer');
    const enquiry = (seatsAsked: string[]) => ({
      tripId: w.tripId,
      fromSeq: 0,
      toSeq: 3,
      seats: seatsAsked,
      passengers: seatsAsked.map(() => person('Priya K', 30)),
      phone: '98400 55555',
    });
    const first = await createEnquiry(enquiry(['L1']), priya.id, NOW, db);
    for (const [k, label] of ['S5', 'S6'].entries()) {
      const results = await Promise.allSettled([
        createEnquiry(enquiry([label]), priya.id, NOW, db),
        holdSeats(hold(w.tripId, [one(k === 0 ? 'L1' : 'L2')], { enquiryId: first.id }), w.team, NOW, db),
      ]);
      expect(results.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))).toEqual(['ok', 'ok']);
      // seats are held once per enquiry: let this hold go so the next round can hold it again
      if (k === 0) {
        const [b] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.enquiryId, first.id));
        await releaseHold(b.id, w.team, NOW, db);
      }
    }
    const held = await db.select().from(bookings).where(eq(bookings.enquiryId, first.id));
    expect(held.map((b) => b.customerId)).toEqual([priya.id, priya.id]);
  });

  it('refuses a seat write inside a transaction that is not a seat transaction', async () => {
    const w = await world();
    await expect(db.transaction((tx) => holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, tx))).rejects.toThrow(/seatTransaction/);
    await expect(db.transaction((tx) => lockTripForSeats(w.tripId, tx))).rejects.toThrow(/seatTransaction/);
    expect(await count(bookings)).toBe(0);
  });

  it('keeps the unique step key under two connections writing the same step directly', async () => {
    const w = await world();
    const s1 = await seatId('S1');
    await db.insert(seatLegs).values([
      { tripId: w.tripId, seatId: s1, fromSeq: 0, toSeq: 1, kind: 'booked' },
      { tripId: w.tripId, seatId: s1, fromSeq: 0, toSeq: 1, kind: 'booked' },
    ]);
    const [a, b] = await db.select({ id: seatLegs.id }).from(seatLegs).orderBy(asc(seatLegs.id));
    const settled = await Promise.allSettled([
      db.insert(seatLegSteps).values({ legId: a.id, tripId: w.tripId, seatId: s1, step: 0 }),
      db.insert(seatLegSteps).values({ legId: b.id, tripId: w.tripId, seatId: s1, step: 0 }),
    ]);
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failure = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(duplicateKey(failure.reason)).not.toBeNull();
    expect(await count(seatLegSteps)).toBe(1);
  });

  it('prices a split passenger by the dearer seat whatever order the seats come in', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 2, paid: {} }), w.admin, NOW, db);
    const a = await holdSeats(hold(w.tripId, [one('S5', 0, { fromSeq: 0, toSeq: 2 }), one('L3', 0, { fromSeq: 2, toSeq: 3 })]), w.ravi, NOW, db);
    await releaseHold(a.bookingId, w.ravi, NOW, db);
    const b = await holdSeats(hold(w.tripId, [one('L3', 0, { fromSeq: 2, toSeq: 3 }), one('S5', 0, { fromSeq: 0, toSeq: 2 })]), w.ravi, NOW, db);
    for (const id of [a.bookingId, b.bookingId]) {
      const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
      expect(row.totalPaise).toBe(80_000);
      const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, id));
      expect(Object.fromEntries(items.map((i) => [i.seatLabel, [i.farePaise, i.isExtra]]))).toEqual({ L3: [80_000, false], S5: [0, true] });
    }
  });

  it('snapshots the surcharge of the day the passenger boards, and keeps it when the rule changes', async () => {
    const w = await world();
    // the night bus leaves Chennai at 21:30 on Wednesday and reaches Trichy at 03:00 on Thursday
    const [rule] = await db.insert(surcharges).values({ name: 'Thursday rush', percent: 20, dateFrom: '2027-03-11', dateTo: '2027-03-11', routeId: w.routeId });
    const fromTrichy = await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 2, toSeq: 3 }), w.team, NOW, db);
    const fromChennai = await holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db);
    const read = async (id: number) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0];
    const t = await read(fromTrichy.bookingId);
    // 500 rupees for the whole way, scaled to Trichy to Madurai (150 of 480 minutes) = 160, plus 20 % = 192
    expect([t.totalPaise, t.surchargePercent, t.surchargeRuleId, t.surchargeName]).toEqual([19_200, 20, Number(rule.insertId), 'Thursday rush']);
    const c = await read(fromChennai.bookingId);
    expect([c.totalPaise, c.surchargePercent, c.surchargeRuleId, c.surchargeName]).toEqual([50_000, 0, null, null]);

    await db.update(surcharges).set({ percent: 50, name: 'Changed' }).where(eq(surcharges.id, Number(rule.insertId)));
    await confirmBooking(fromTrichy.bookingId, {}, w.team, later(1), db);
    const after = await read(fromTrichy.bookingId);
    expect([after.totalPaise, after.surchargePercent, after.surchargeName]).toEqual([19_200, 20, 'Thursday rush']);
    const [item] = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, fromTrichy.bookingId));
    expect(item.farePaise).toBe(19_200);
  });

  it('is refused by the database itself: an overlapping leg written past every check breaks the unique step key', async () => {
    const w = await world();
    const first = await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 2 }), w.team, NOW, db);
    const [p] = await db.select({ id: bookingPassengers.id }).from(bookingPassengers).where(eq(bookingPassengers.bookingId, first.bookingId));
    const s1 = await seatId('S1');
    const err = await refused(
      seatTransaction(db, async (tx) => {
        await lockTripForSeats(w.tripId, tx);
        await placeLeg(tx, { tripId: w.tripId, seatId: s1, seatLabel: 'S1', fromSeq: 1, toSeq: 3, kind: 'hold', expiresAt: later(20), bookingId: first.bookingId, passengerId: p.id, createdBy: w.admin.id });
      }),
    );
    expect(err.message).toContain('S1 was just taken');
    expect(await count(seatLegs)).toBe(1);
    expect(await count(seatLegSteps)).toBe(2);
  });

  it('lets one seat be held Chennai to Villupuram and Villupuram to Trichy (the parts only touch)', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 0, toSeq: 1 }), w.team, NOW, db);
    await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 2 }), w.admin, NOW, db);
    expect(await count(seatLegs)).toBe(2);
    expect(await count(seatLegSteps)).toBe(2);
  });

  it('confirms in the same transaction when payment is received', async () => {
    const w = await world();
    const res = await holdSeats(hold(w.tripId, [one('S1'), one('S2', 1)], { paid: {} }), w.team, NOW, db);
    expect(res.status).toBe('confirmed');
    expect(res.holdExpiresAt).toBeNull();
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.status).toBe('confirmed');
    expect(b.confirmedAt?.getTime()).toBe(NOW.getTime());
    expect(b.confirmedBy).toBe(w.team.id);
    expect(b.holdExpiresAt).toBeNull();
    expect(b.utr).toBeNull();
    const legs = await legsOf(b.id);
    expect(legs.map((l) => [l.kind, l.expiresAt])).toEqual([
      ['booked', null],
      ['booked', null],
    ]);
    expect(await stepsOf(legs.map((l) => l.id))).toHaveLength(6);
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events.map((e) => e.kind)).toEqual(['confirmed']);
  });

  it('refuses a quota seat to the team, sells it for the trip’s conductor, and refuses another conductor', async () => {
    const w = await world();
    expect((await refused(holdSeats(hold(w.tripId, [one('S4')]), w.team, NOW, db))).message).toContain('Kept for the conductor');
    expect((await refused(holdSeats(hold(w.tripId, [one('S4')]), w.admin, NOW, db))).message).toContain('Kept for the conductor');
    expect((await refused(holdSeats(hold(w.tripId, [one('S4')]), w.kumar, NOW, db))).message).toMatch(/not the conductor/i);
    const res = await holdSeats(hold(w.tripId, [one('S4')], { paid: {} }), w.ravi, NOW, db);
    expect(res.status).toBe('confirmed');
    const [item] = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId));
    expect(item.isQuota).toBe(true);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.channel).toBe('conductor');
  });

  it('refuses a conductor who is not on this trip (his usual bus, another day)', async () => {
    const w = await world();
    const kumar = { ...w.kumar, busId: w.busId };
    expect((await refused(holdSeats(hold(w.tripId, [one('S1')]), kumar, NOW, db))).message).toMatch(/not the conductor/i);
    expect(await count(bookings)).toBe(0);
  });

  it('refuses customers and agents', async () => {
    const w = await world();
    const customer = await addUser('Priya', 'customer');
    const agent = await addUser('Babu', 'agent');
    await refused(holdSeats(hold(w.tripId, [one('S1')]), customer, NOW, db));
    await refused(holdSeats(hold(w.tripId, [one('S1')]), agent, NOW, db));
    expect(await count(bookings)).toBe(0);
  });

  it('refuses the team once the bus has left the boarding stop', async () => {
    const w = await world();
    const afterBoarding = new Date(NIGHT_BUS.getTime() + MIN);
    const err = await refused(holdSeats(hold(w.tripId, [one('S1')]), w.team, afterBoarding, db));
    expect(err.message).toContain('left Chennai');
    // the trip's conductor still sells on board, until the drop stop
    const res = await holdSeats(hold(w.tripId, [one('S1')], { paid: {} }), w.ravi, afterBoarding, db);
    expect(res.status).toBe('confirmed');
  });

  it('turns a partly free seat picked by the team into a request on its free run, and refuses payment while it waits', async () => {
    const w = await world();
    // S2 sold Chennai to Villupuram: for Chennai to Madurai it is free from Villupuram
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);

    const paidErr = await refused(holdSeats(hold(w.tripId, [ask('S2', 1, 3)], { paid: {} }), w.team, NOW, db));
    expect(paidErr.message).toContain('S2');
    expect(await count(seatRequests)).toBe(0);

    const res = await holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db);
    expect(res.status).toBe('held');
    expect(res.requests).toEqual([{ label: 'S2', freeFromCity: 'Villupuram', freeToCity: 'Madurai' }]);

    const reqs = await db.select().from(seatRequests);
    expect(reqs).toHaveLength(1);
    const r = reqs[0];
    expect(r.status).toBe('pending');
    expect(r.bookingId).toBe(res.bookingId);
    expect([r.askFrom, r.askTo, r.freeFrom, r.freeTo]).toEqual([0, 3, 1, 3]);
    expect(r.askedBy).toBe(w.team.id);
    expect(r.escalatesAt.getTime()).toBe(later(10).getTime());

    const legs = await legsOf(res.bookingId);
    expect(legs).toHaveLength(1);
    expect(legs[0].kind).toBe('request');
    expect([legs[0].fromSeq, legs[0].toSeq]).toEqual([1, 3]);
    expect(legs[0].requestId).toBe(r.id);
    expect(legs[0].expiresAt?.getTime()).toBe(res.holdExpiresAt?.getTime());
    expect(await stepsOf([legs[0].id])).toHaveLength(2);

    const [item] = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId));
    expect([item.fromSeq, item.toSeq, item.farePaise]).toEqual([1, 3, 50_000]);

    const confirmErr = await refused(confirmBooking(res.bookingId, {}, w.team, NOW, db));
    expect(confirmErr.message).toContain('S2');
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.status).toBe('held');
  });

  it('lets the trip’s conductor put one passenger on L3 Trichy to Madurai and S5 Chennai to Trichy, with no request', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 2, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(
      hold(w.tripId, [one('L3', 0, { fromSeq: 2, toSeq: 3 }), one('S5', 0, { fromSeq: 0, toSeq: 2 })], { paid: {} }),
      w.ravi,
      NOW,
      db,
    );
    expect(res.status).toBe('confirmed');
    expect(res.requests).toEqual([]);
    expect(await count(seatRequests)).toBe(0);
    const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId)).orderBy(asc(bookingItems.id));
    expect(items.map((i) => [i.seatLabel, i.fromSeq, i.toSeq, i.farePaise, i.isExtra])).toEqual([
      ['L3', 2, 3, 80_000, false],
      ['S5', 0, 2, 0, true],
    ]);
    expect(items[0].passengerId).toBe(items[1].passengerId);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.totalPaise).toBe(80_000);
  });

  it('asks the trip’s conductor for a second seat when his pick is only partly free', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 2, paid: {} }), w.admin, NOW, db);
    const err = await refused(holdSeats(hold(w.tripId, [one('L3')]), w.ravi, NOW, db));
    expect(err.message).toContain('L3');
    expect(err.message).toContain('Trichy');
    expect(await count(seatRequests)).toBe(0);
  });

  it('refuses split seats that leave a gap, overlap, or come from the team', async () => {
    const w = await world();
    const gap = hold(w.tripId, [one('L3', 0, { fromSeq: 2, toSeq: 3 }), one('S5', 0, { fromSeq: 0, toSeq: 1 })]);
    expect((await refused(holdSeats(gap, w.ravi, NOW, db))).message).toContain('Villupuram');
    const overlap = hold(w.tripId, [one('L3', 0, { fromSeq: 1, toSeq: 3 }), one('S5', 0, { fromSeq: 0, toSeq: 2 })]);
    await refused(holdSeats(overlap, w.ravi, NOW, db));
    const good = hold(w.tripId, [one('L3', 0, { fromSeq: 2, toSeq: 3 }), one('S5', 0, { fromSeq: 0, toSeq: 2 })]);
    await refused(holdSeats(good, w.team, NOW, db));
    // a single seat for less than the part is a gap too
    await refused(holdSeats(hold(w.tripId, [one('S1', 0, { fromSeq: 0, toSeq: 2 })]), w.team, NOW, db));
    expect(await count(bookings)).toBe(0);
  });

  it('refuses 11 seats in one booking', async () => {
    const w = await world();
    const labels = ['L1', 'L2', 'L3', 'U1', 'S1', 'S2', 'S3', 'S5', 'S6', 'S7', 'S8'];
    const err = await refused(holdSeats(hold(w.tripId, labels.map((l, i) => one(l, i))), w.team, NOW, db));
    expect(err.message).toContain('10');
    expect(await count(bookings)).toBe(0);
  });

  it('checks the passengers, the phone and the email', async () => {
    const w = await world();
    const err = await refused(
      holdSeats(hold(w.tripId, [one('S1')], { passengers: [person('', 0, 'x')], phone: '12', email: 'nope' }), w.team, NOW, db),
    );
    expect(Object.keys(err.fields).sort()).toEqual(['email', 'passenger.0.age', 'passenger.0.gender', 'passenger.0.name', 'phone']);
  });

  it('refuses a seat named twice, a seat not on the bus, and a cancelled trip', async () => {
    const w = await world();
    expect((await refused(holdSeats(hold(w.tripId, [one('S1'), one('S1', 1)]), w.team, NOW, db))).message).toContain('S1');
    expect((await refused(holdSeats(hold(w.tripId, [one('Z9')]), w.team, NOW, db))).message).toContain('Z9');
    await db.update(trips).set({ status: 'cancelled' }).where(eq(trips.id, w.tripId));
    expect((await refused(holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db))).message).toContain('cancelled');
  });
});

describe('confirmBooking', () => {
  it('turns a live hold into a booking, with the UPI reference', async () => {
    const w = await world();
    const res = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    const out = await confirmBooking(res.bookingId, { utr: '4123 4567 8901' }, w.team, later(5), db);
    expect(out.code).toBe(res.code);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(out.ticketToken).toBe(b.ticketToken);
    expect(b.status).toBe('confirmed');
    expect(b.utr).toBe('412345678901');
    expect(b.confirmedAt?.getTime()).toBe(later(5).getTime());
    const legs = await legsOf(b.id);
    expect(legs.map((l) => [l.kind, l.expiresAt])).toEqual([['booked', null]]);
    expect(await stepsOf(legs.map((l) => l.id))).toHaveLength(3);
    const log = await db.select().from(activityLog).where(eq(activityLog.action, 'confirm_booking'));
    expect(log).toHaveLength(1);
  });

  it('refuses after the hold ran out and someone else took the seat, naming it', async () => {
    const w = await world();
    const first = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 2 }), w.admin, later(25), db);
    const err = await refused(confirmBooking(first.bookingId, {}, w.team, later(30), db));
    expect(err.message).toContain('S1');
    const [b] = await db.select().from(bookings).where(eq(bookings.id, first.bookingId));
    expect(b.status).toBe('held');
    expect(await count(seatLegs)).toBe(1);
  });

  it('confirms after the hold ran out when nobody took the seat, swept or not', async () => {
    const w = await world();
    const a = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    const b = await holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db);
    await sweepExpired(later(22), db);
    expect((await db.select().from(bookings).where(eq(bookings.id, b.bookingId)))[0].status).toBe('expired');

    await confirmBooking(a.bookingId, {}, w.team, later(30), db);
    await confirmBooking(b.bookingId, {}, w.team, later(30), db);
    for (const id of [a.bookingId, b.bookingId]) {
      const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
      expect(row.status).toBe('confirmed');
      const legs = await legsOf(id);
      expect(legs.map((l) => l.kind)).toEqual(['booked']);
      expect(await stepsOf(legs.map((l) => l.id))).toHaveLength(3);
    }
  });

  it('refuses a UPI reference already used, naming the booking', async () => {
    const w = await world();
    const a = await holdSeats(hold(w.tripId, [one('S1')], { paid: { utr: '412345678901' } }), w.team, NOW, db);
    const b = await holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db);
    const err = await refused(confirmBooking(b.bookingId, { utr: '4123 4567 8901' }, w.team, NOW, db));
    expect(err.message).toBe(`That UPI reference was already used for ${a.code}.`);
    expect(err.fields.utr).toBeTruthy();
    const again = await refused(holdSeats(hold(w.tripId, [one('S3')], { paid: { utr: '412345678901' } }), w.team, NOW, db));
    expect(again.message).toContain(a.code);
    expect((await refused(confirmBooking(b.bookingId, { utr: '12345' }, w.team, NOW, db))).message).toContain('12 digits');
  });

  it('refuses a conductor of another trip, and a booking already confirmed or let go', async () => {
    const w = await world();
    const a = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    expect((await refused(confirmBooking(a.bookingId, {}, w.kumar, NOW, db))).message).toMatch(/not the conductor/i);
    await confirmBooking(a.bookingId, {}, w.ravi, NOW, db);
    await refused(confirmBooking(a.bookingId, {}, w.team, NOW, db));
    const b = await holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db);
    await releaseHold(b.bookingId, w.team, NOW, db);
    await refused(confirmBooking(b.bookingId, {}, w.team, NOW, db));
  });
  it('refuses the team a quota seat on a hold that ran out, and lets the trip’s conductor confirm it', async () => {
    const w = await world();
    const quota = await holdSeats(hold(w.tripId, [one('S4')]), w.ravi, NOW, db);
    expect((await refused(confirmBooking(quota.bookingId, {}, w.team, later(30), db))).message).toContain('Kept for the conductor');
    await sweepExpired(later(31), db);
    expect((await refused(confirmBooking(quota.bookingId, {}, w.admin, later(32), db))).message).toContain('Kept for the conductor');
    await confirmBooking(quota.bookingId, {}, w.ravi, later(33), db);
    expect((await db.select().from(bookings).where(eq(bookings.id, quota.bookingId)))[0].status).toBe('confirmed');
  });

  it('says a request lapsed, not that it is waiting, once the hold ran out', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db);
    expect((await refused(confirmBooking(res.bookingId, {}, w.team, later(5), db))).message).toContain('waiting for the conductor');
    expect((await refused(confirmBooking(res.bookingId, {}, w.team, later(25), db))).message).toContain('ran out before the conductor decided on S2');
  });

  it('lets exactly one of "Payment received" on a run-out hold and a new hold of its seat win', async () => {
    const w = await world();
    const first = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    const settled = await Promise.allSettled([
      confirmBooking(first.bookingId, {}, w.team, later(30), db),
      holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 2 }), w.admin, later(30), db),
    ]);
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((loser.reason as BookingError).message).toContain('S1');
    expect(await count(seatLegs)).toBe(1);
    const steps = await db.select().from(seatLegSteps);
    expect(steps.length === 3 || steps.length === 1).toBe(true);
  });

  it('lets one UPI reference be used once when two trips confirm with it at the same moment', async () => {
    const w = await world();
    const [b2] = await db.insert(buses).values({ code: 'bus_102', name: 'Day Rider', amenities: [], isAc: false, busType: 'seater', seatPattern: '2+2' });
    const bus2 = Number(b2.insertId);
    await db.insert(seats).values({ busId: bus2, label: 'S1', kind: 'seater', deck: 'lower', row: 0, col: 0 });
    const [t2] = await db.insert(trips).values({ busId: bus2, routeId: w.routeId, departAt: NIGHT_BUS, status: 'scheduled' });
    const a = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    const b = await holdSeats(hold(Number(t2.insertId), [one('S1')]), w.team, NOW, db);
    const settled = await Promise.allSettled([
      confirmBooking(a.bookingId, { utr: '412345678901' }, w.team, later(1), db),
      confirmBooking(b.bookingId, { utr: '412345678901' }, w.admin, later(1), db),
    ]);
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(loser.reason).toBeInstanceOf(BookingError);
    expect((loser.reason as BookingError).message).toMatch(/^That UPI reference was already used for BR-[2-9A-HJ-NP-Z]{6}\.$/);
    const confirmed = await db.select().from(bookings).where(eq(bookings.status, 'confirmed'));
    expect(confirmed).toHaveLength(1);
  });

  it('never leaves a mix when the sweep and "Payment received" meet on a run-out hold', async () => {
    const w = await world();
    const res = await holdSeats(hold(w.tripId, [one('S1'), one('S2', 1)]), w.team, NOW, db);
    await Promise.allSettled([sweepExpired(later(25), db), confirmBooking(res.bookingId, {}, w.team, later(25), db)]);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    const legs = await legsOf(res.bookingId);
    if (b.status === 'confirmed') {
      expect(legs.map((l) => l.kind)).toEqual(['booked', 'booked']);
      expect(await stepsOf(legs.map((l) => l.id))).toHaveLength(6);
    } else {
      expect(b.status).toBe('expired');
      expect(legs).toHaveLength(0);
      expect(await count(seatLegSteps)).toBe(0);
    }
  });
  it('tells a conductor of another trip the same thing whatever the booking’s status (no probing)', async () => {
    const w = await world();
    const held = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    const confirmed = await holdSeats(hold(w.tripId, [one('S2')], { paid: {} }), w.team, NOW, db);
    const released = await holdSeats(hold(w.tripId, [one('S3')]), w.team, NOW, db);
    await releaseHold(released.bookingId, w.team, NOW, db);
    const ranOut = await holdSeats(hold(w.tripId, [one('S5')]), w.team, later(-30), db);
    await sweepExpired(NOW, db);
    const messages = new Set<string>();
    for (const b of [held, confirmed, released, ranOut]) {
      messages.add((await refused(confirmBooking(b.bookingId, {}, w.kumar, NOW, db))).message);
      messages.add((await refused(releaseHold(b.bookingId, w.kumar, NOW, db))).message);
      messages.add((await refused(addSeatToHold(b.bookingId, 1, { label: 'S6', fromSeq: 0, toSeq: 3 }, w.kumar, NOW, db))).message);
    }
    expect([...messages]).toEqual(['You are not the conductor of this trip, so you can’t sell its seats.']);
  });
});

describe('releaseHold', () => {
  it('lets the hold go: status released, legs and steps gone, its request lapsed, an event and a log line', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [one('S1'), ask('S2', 1, 3, 1)]), w.team, NOW, db);
    await releaseHold(res.bookingId, w.team, later(2), db);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.status).toBe('released');
    expect(await legsOf(res.bookingId)).toHaveLength(0);
    expect(await count(seatLegSteps)).toBe(1);
    expect((await db.select().from(seatRequests))[0].status).toBe('lapsed');
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events.map((e) => e.kind)).toEqual(['held', 'released']);
    expect(await db.select().from(activityLog).where(eq(activityLog.action, 'release_hold'))).toHaveLength(1);
    await refused(releaseHold(res.bookingId, w.team, later(3), db));
  });
});

describe('addSeatToHold', () => {
  it('adds a seat for the rest of a passenger’s part, at no extra fare', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db);
    const [p] = await db.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, res.bookingId));
    // a taken seat (S2 is sold Chennai to Villupuram) is refused, naming it
    expect((await refused(addSeatToHold(res.bookingId, p.id, { label: 'S2', fromSeq: 0, toSeq: 1 }, w.team, later(1), db))).message).toContain('S2');
    await addSeatToHold(res.bookingId, p.id, { label: 'S5', fromSeq: 0, toSeq: 1 }, w.team, later(1), db);
    const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId)).orderBy(asc(bookingItems.id));
    expect(items.map((i) => [i.seatLabel, i.fromSeq, i.toSeq, i.farePaise, i.isExtra])).toEqual([
      ['S2', 1, 3, 50_000, false],
      ['S5', 0, 1, 0, true],
    ]);
    const legs = await legsOf(res.bookingId);
    expect(legs).toHaveLength(2);
    const s5 = legs[1];
    expect(s5.kind).toBe('hold');
    expect(s5.expiresAt?.getTime()).toBe(res.holdExpiresAt?.getTime());
    // a seat over a stretch the passenger already has is refused
    expect((await refused(addSeatToHold(res.bookingId, p.id, { label: 'S6', fromSeq: 1, toSeq: 2 }, w.team, later(1), db))).message).toContain('already has S2');
    // and after the hold ran out, nothing more is added
    await refused(addSeatToHold(res.bookingId, p.id, { label: 'S6', fromSeq: 0, toSeq: 1 }, w.team, later(25), db));
    expect(await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId))).toHaveLength(2);
  });
});

describe('addSeatToHold: fares and the extra-seat limit', () => {
  it('moves the fare to a dearer seat added for the passenger, the old seat becoming the ₹0 extra', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [ask('S2', 1, 3)]), w.team, NOW, db);
    const [p] = await db.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, res.bookingId));
    await addSeatToHold(res.bookingId, p.id, { label: 'L1', fromSeq: 0, toSeq: 1 }, w.team, later(1), db);
    const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId)).orderBy(asc(bookingItems.id));
    expect(items.map((i) => [i.seatLabel, i.farePaise, i.isExtra])).toEqual([
      ['S2', 0, true],
      ['L1', 80_000, false],
    ]);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.totalPaise).toBe(80_000);
  });

  it('gives one passenger at most two extra seats (a 5-stop route)', async () => {
    const w = await world();
    const [r] = await db.insert(routes).values({ name: 'Chennai to Tirunelveli' });
    const routeId = Number(r.insertId);
    await db.insert(stops).values([
      { routeId, seq: 0, city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
      { routeId, seq: 1, city: 'Villupuram', point: 'New bus stand', minutesFromStart: 150 },
      { routeId, seq: 2, city: 'Trichy', point: 'Central bus stand', minutesFromStart: 330 },
      { routeId, seq: 3, city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 480 },
      { routeId, seq: 4, city: 'Tirunelveli', point: 'New bus stand', minutesFromStart: 640 },
    ]);
    await db.insert(fares).values([
      { routeId, fromSeq: 0, toSeq: 4, seatClass: 'seater', amountPaise: 60_000 },
      { routeId, fromSeq: 0, toSeq: 4, seatClass: 'sleeper_lower', amountPaise: 90_000 },
    ]);
    const [t] = await db.insert(trips).values({ busId: w.busId, routeId, departAt: new Date(NIGHT_BUS.getTime() + 2 * 24 * 60 * MIN), status: 'scheduled', conductorId: w.ravi.id });
    const tripId = Number(t.insertId);
    // S2 sold Chennai to Madurai: free only Madurai to Tirunelveli
    await holdSeats(hold(tripId, [one('S2')], { paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(tripId, [ask('S2', 3, 4)], { toSeq: 4 }), w.team, NOW, db);
    const [p] = await db.select().from(bookingPassengers).where(eq(bookingPassengers.bookingId, res.bookingId));
    await addSeatToHold(res.bookingId, p.id, { label: 'S5', fromSeq: 0, toSeq: 1 }, w.team, later(1), db);
    await addSeatToHold(res.bookingId, p.id, { label: 'S6', fromSeq: 1, toSeq: 2 }, w.team, later(1), db);
    const third = await refused(addSeatToHold(res.bookingId, p.id, { label: 'S7', fromSeq: 2, toSeq: 3 }, w.team, later(1), db));
    expect(third.message).toContain('already has 2 extra seats');
    expect(await db.select().from(bookingItems).where(eq(bookingItems.bookingId, res.bookingId))).toHaveLength(3);
  });
});

describe('sweepExpired', () => {
  it('turns a run-out hold expired, removes its legs and steps, and lapses its requests', async () => {
    const w = await world();
    const sold = await holdSeats(hold(w.tripId, [one('S2')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    const res = await holdSeats(hold(w.tripId, [one('S1'), ask('S2', 1, 3, 1)]), w.team, NOW, db);
    const live = await holdSeats(hold(w.tripId, [one('S3')]), w.team, later(10), db);

    expect(await sweepExpired(later(19), db)).toEqual({ holds: 0, requests: 0, enquiries: 0 });
    expect(await sweepExpired(later(21), db)).toEqual({ holds: 1, requests: 1, enquiries: 0 });

    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.bookingId));
    expect(b.status).toBe('expired');
    expect(await legsOf(res.bookingId)).toHaveLength(0);
    expect((await db.select().from(seatRequests))[0].status).toBe('lapsed');
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events.map((e) => [e.kind, e.byUser])).toEqual([
      ['held', w.team.id],
      ['expired', null],
    ]);
    // the sold seat and the live hold stay
    expect(await legsOf(sold.bookingId)).toHaveLength(1);
    expect(await legsOf(live.bookingId)).toHaveLength(1);
    expect(await count(seatLegSteps)).toBe(1 + 3);
    expect(await sweepExpired(later(22), db)).toEqual({ holds: 0, requests: 0, enquiries: 0 });
  });
});

describe('sweepExpired for one trip', () => {
  it('sweeps only the trip asked for', async () => {
    const w = await world();
    const [t] = await db.insert(trips).values({ busId: w.busId, routeId: w.routeId, departAt: new Date(NIGHT_BUS.getTime() + 24 * 60 * MIN), status: 'scheduled', conductorId: w.ravi.id });
    const other = Number(t.insertId);
    const mine = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    const theirs = await holdSeats(hold(other, [one('S1')]), w.team, NOW, db);
    expect(await sweepExpired(later(21), db, 100, { tripId: w.tripId })).toEqual({ holds: 1, requests: 0, enquiries: 0 });
    const status = async (id: number) => (await db.select({ s: bookings.status }).from(bookings).where(eq(bookings.id, id)))[0].s;
    expect(await status(mine.bookingId)).toBe('expired');
    expect(await status(theirs.bookingId)).toBe('held');
    expect(await sweepExpired(later(21), db)).toEqual({ holds: 1, requests: 0, enquiries: 0 });
  });
});

describe('cancelTrip', () => {
  it('is refused while a hold is live on the trip', async () => {
    const w = await world();
    await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    try {
      await cancelTrip(w.tripId, w.admin.id, db);
      throw new Error('expected a refusal');
    } catch (error) {
      expect(error).toBeInstanceOf(ScheduleError);
      expect((error as ScheduleError).fields.form).toContain('on hold');
    }
    const [t] = await db.select().from(trips).where(eq(trips.id, w.tripId));
    expect(t.status).toBe('scheduled');
  });
});

describe('the 0007 backfill', () => {
  it('gives every leg already there one step row per stop step', async () => {
    const w = await world();
    const s1 = await seatId('S1');
    const s2 = await seatId('S2');
    await db.insert(seatLegs).values([
      { tripId: w.tripId, seatId: s1, fromSeq: 0, toSeq: 3, kind: 'booked' },
      { tripId: w.tripId, seatId: s2, fromSeq: 1, toSeq: 2, kind: 'booked' },
    ]);
    const dir = path.resolve(process.cwd(), 'drizzle');
    const file = readdirSync(dir).find((f) => f.startsWith('0007_') && f.endsWith('.sql'))!;
    const statements = readFileSync(path.join(dir, file), 'utf8').split('--> statement-breakpoint');
    const backfill = statements.find((s) => s.includes('INSERT INTO `seat_leg_steps`'));
    expect(backfill).toBeTruthy();
    await db.execute(sql.raw(backfill!));
    const steps = await db.select().from(seatLegSteps).orderBy(asc(seatLegSteps.seatId), asc(seatLegSteps.step));
    expect(steps.map((s) => [s.seatId, s.step])).toEqual([
      ...legSteps(0, 3).map((n) => [s1, n]),
      ...legSteps(1, 2).map((n) => [s2, n]),
    ]);
    expect(steps.every((s) => s.tripId === w.tripId)).toBe(true);
    // and against a later booking, the old legs count
    const err = await refused(holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 1, toSeq: 3 }), w.team, NOW, db));
    expect(err.message).toContain('S1');
  });
});
