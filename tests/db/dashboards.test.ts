import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { bookingItems, bookingPassengers, bookings, enquiries, seatLegs, seatRequests, seats, trips } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import {
  adminDashboard,
  conductorDashboard,
  conductorTakings,
  customerHome,
  enquiryCounts,
  enquiryQueue,
  istDayStart,
  liveCounts,
  loadAgentRanking,
  loadCancellations,
  loadChatsWaiting,
  loadPaymentsToCheck,
  myLiveHolds,
  occupancyByRoute,
  teamDashboard,
} from '@/lib/server/dashboards';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';
import { addUser, later, NIGHT_BUS, NOW, world, type World } from './booking-world';

/* The dashboards read real rows only. Bookings are written straight into the tables here (the
   rules that make them are tested in holds and bookings); these tests are about what is counted. */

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

let codeN = 0;

async function seatId(label: string) {
  const [s] = await db.select({ id: seats.id }).from(seats).where(eqSeat(label));
  return s.id;
}

const eqSeat = (label: string) => and(eq(seats.busId, w.busId), eq(seats.label, label));

type Sale = {
  tripId?: number;
  status?: 'held' | 'confirmed' | 'cancelled';
  channel?: 'admin' | 'team' | 'conductor';
  by: SessionUser;
  confirmedBy?: SessionUser | null;
  customerId?: number | null;
  enquiryId?: number | null;
  agentId?: number | null;
  labels: string[];
  fromSeq?: number;
  toSeq?: number;
  paise: number;
  confirmedAt?: Date | null;
  holdExpiresAt?: Date | null;
};

async function sale(s: Sale): Promise<number> {
  codeN += 1;
  const tripId = s.tripId ?? w.tripId;
  const status = s.status ?? 'confirmed';
  const fromSeq = s.fromSeq ?? 0;
  const toSeq = s.toSeq ?? 3;
  const [b] = await db.insert(bookings).values({
    code: `BR${String(codeN).padStart(4, '0')}`,
    ticketToken: `tok${String(codeN).padStart(29, '0')}`,
    tripId,
    fromSeq,
    toSeq,
    status,
    channel: s.channel ?? (s.by.role as 'admin' | 'team' | 'conductor'),
    bookedBy: s.by.id,
    customerId: s.customerId ?? null,
    enquiryId: s.enquiryId ?? null,
    agentId: s.agentId ?? null,
    contactPhone: '+919840012345',
    totalPaise: s.paise,
    holdExpiresAt: status === 'held' ? (s.holdExpiresAt ?? later(15)) : null,
    confirmedAt: status === 'held' ? null : (s.confirmedAt ?? NOW),
    confirmedBy: status === 'held' ? null : (s.confirmedBy === undefined ? s.by.id : s.confirmedBy?.id ?? null),
  });
  const bookingId = Number(b.insertId);
  for (const label of s.labels) {
    const [p] = await db.insert(bookingPassengers).values({ bookingId, name: `P ${label}`, age: 30, gender: 'female' });
    const passengerId = Number(p.insertId);
    const sid = await seatId(label);
    await db.insert(bookingItems).values({ bookingId, passengerId, seatId: sid, seatLabel: label, seatClass: 'seater', fromSeq, toSeq, farePaise: Math.round(s.paise / s.labels.length) });
    if (status !== 'cancelled') {
      await db.insert(seatLegs).values({
        tripId,
        seatId: sid,
        fromSeq,
        toSeq,
        kind: status === 'confirmed' ? 'booked' : 'hold',
        expiresAt: status === 'held' ? (s.holdExpiresAt ?? later(15)) : null,
        bookingId,
        passengerId,
      });
    }
  }
  return bookingId;
}

async function enquiry(customerId: number, over: Partial<typeof enquiries.$inferInsert> = {}) {
  const [e] = await db.insert(enquiries).values({
    customerId,
    tripId: w.tripId,
    fromSeq: 0,
    toSeq: 3,
    seats: [{ label: 'S1', seatClass: 'seater', farePaise: 50_000, partly: false, fareProvisional: false }],
    seaterCount: 1,
    passengers: [{ name: 'Meena', age: 30, gender: 'female' }],
    contactPhone: '+919840012345',
    totalPaise: 50_000,
    ...over,
  });
  return Number(e.insertId);
}

describe('India days', () => {
  it('starts a day at midnight India time', () => {
    expect(istDayStart('2027-03-09').toISOString()).toBe('2027-03-08T18:30:00.000Z');
  });
});

describe('admin', () => {
  it('counts confirmed sales today and over 7 days, by channel, never holds or cancelled ones', async () => {
    await sale({ by: w.team, labels: ['S1', 'S2'], paise: 100_000 });
    await sale({ by: w.ravi, labels: ['S3'], paise: 50_000, confirmedAt: later(-3 * 24 * 60) });
    await sale({ by: w.admin, labels: ['S5'], paise: 50_000, confirmedAt: later(-8 * 24 * 60) }); // outside the week
    await sale({ by: w.team, labels: ['S6'], paise: 50_000, status: 'held' });
    await sale({ by: w.team, labels: ['S7'], paise: 50_000, status: 'cancelled' });
    const d = await adminDashboard(NOW, db);
    expect(d.sales.today).toEqual({ bookings: 1, seats: 2, takingsPaise: 100_000 });
    expect(d.sales.week).toEqual({ bookings: 2, seats: 3, takingsPaise: 150_000 });
    expect(d.channels.find((c) => c.channel === 'conductor')).toEqual({ channel: 'conductor', bookings: 1, seats: 1, takingsPaise: 50_000 });
    expect(d.channels.find((c) => c.channel === 'admin')?.bookings).toBe(0);
    // nothing waiting, nothing cancelled, no agent on any sale
    expect(d.payments).toEqual({ count: 0, oldestAt: null, items: [] });
    expect(d.cancellations).toEqual({ week: 0, refundsPaise: 0 });
    expect(d.agents).toEqual([]);
  });

  it('occupancy is seat-stops sold over seat-stops on offer', async () => {
    // a trip today: 12 seats x 3 steps = 36; one seat the whole way (3) and one for half (stop 0 to 1, 1 step)
    const [t] = await db.insert(trips).values({ busId: w.busId, routeId: w.routeId, departAt: later(60), status: 'scheduled', conductorId: w.ravi.id });
    const tripId = Number(t.insertId);
    await sale({ tripId, by: w.team, labels: ['S1'], paise: 50_000 });
    await sale({ tripId, by: w.team, labels: ['S2'], paise: 20_000, fromSeq: 0, toSeq: 1 });
    const occ = await occupancyByRoute(NOW, db);
    expect(occ).toHaveLength(1);
    expect(occ[0]).toMatchObject({ routeId: w.routeId, trips: 1, soldSteps: 4, capacitySteps: 36, pct: 11 });
  });

  it('counts live holds and requests, and enquiries still open on trips yet to leave', async () => {
    const held = await sale({ by: w.team, labels: ['S1', 'S2'], paise: 100_000, status: 'held' });
    await sale({ by: w.team, labels: ['S3'], paise: 50_000, status: 'held', holdExpiresAt: later(-1) }); // run out
    const [p] = await db.select({ id: bookingPassengers.id }).from(bookingPassengers).where(eq(bookingPassengers.bookingId, held)).limit(1);
    await db.insert(seatRequests).values({ tripId: w.tripId, seatId: await seatId('S5'), bookingId: held, passengerId: p.id, askFrom: 0, askTo: 3, freeFrom: 0, freeTo: 2, askedBy: w.team.id, escalatesAt: later(-5) });
    await db.insert(seatRequests).values({ tripId: w.tripId, seatId: await seatId('S6'), bookingId: held, passengerId: p.id, askFrom: 0, askTo: 3, freeFrom: 0, freeTo: 2, askedBy: w.team.id, escalatesAt: later(5) });
    expect(await liveCounts(NOW, db)).toEqual({ holds: 1, heldSeats: 2, requests: 2, escalated: 1 });

    const meena = await addUser(db, 'Meena', 'customer');
    await enquiry(meena.id);
    await enquiry(meena.id, { status: 'claimed', claimedBy: w.team.id });
    await enquiry(meena.id, { status: 'cancelled' });
    const counts = await enquiryCounts(NOW, db);
    // the trip leaves tomorrow night (India): both urgent
    expect(counts).toMatchObject({ open: 2, unclaimed: 1, urgent: 2 });
  });
});

describe('ticket team', () => {
  it('queues new enquiries and their own, urgent first, never another member’s', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const other = await addUser(db, 'Priya', 'team');
    const [far] = await db.insert(trips).values({ busId: w.busId, routeId: w.routeId, departAt: later(5 * 24 * 60, NIGHT_BUS), status: 'scheduled' });
    const late = await enquiry(meena.id, { tripId: Number(far.insertId) });
    const soon = await enquiry(meena.id);
    const mine = await enquiry(meena.id, { status: 'seats_held', claimedBy: w.team.id });
    await enquiry(meena.id, { status: 'claimed', claimedBy: other.id });
    const q = await enquiryQueue(w.team, NOW, 20, db);
    expect(q.total).toBe(3);
    expect(q.items.map((e) => e.id)).toEqual([soon, mine, late]);
    expect(q.items[0]).toMatchObject({ urgent: true, fromCity: 'Chennai', toCity: 'Madurai', passengers: 1, customerName: 'Meena' });
    expect(q.items.find((e) => e.id === mine)?.mine).toBe(true);
  });

  it('shows only this person’s holds still running', async () => {
    await sale({ by: w.team, labels: ['S1'], paise: 50_000, status: 'held' });
    await sale({ by: w.admin, labels: ['S2'], paise: 50_000, status: 'held' });
    await sale({ by: w.team, labels: ['S3'], paise: 50_000, status: 'held', holdExpiresAt: later(-1) });
    const holds = await myLiveHolds(w.team, NOW, db);
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ seats: 1, totalPaise: 50_000, routeName: 'Chennai to Madurai' });
    const d = await teamDashboard(w.team, NOW, db);
    expect(d.holds).toHaveLength(1);
    expect(d.chats).toEqual({ count: 0, items: [] });
  });
});

describe('conductor', () => {
  it('counts only trips he conducts, never another trip of the same bus', async () => {
    const [t] = await db.insert(trips).values({ busId: w.busId, routeId: w.routeId, departAt: later(24 * 60, NIGHT_BUS), status: 'scheduled', conductorId: w.kumar.id });
    const kumarsTrip = Number(t.insertId);
    await sale({ by: w.ravi, labels: ['S1'], paise: 50_000 });
    await sale({ by: w.ravi, labels: ['S2'], paise: 50_000, confirmedAt: later(-2 * 24 * 60) });
    // sold by Ravi on Kumar's trip (not possible at the desk, but never counted for Ravi either way)
    await sale({ tripId: kumarsTrip, by: w.ravi, labels: ['S3'], paise: 50_000 });
    // the office's sale on Ravi's trip: not money Ravi took
    await sale({ by: w.team, labels: ['S5'], paise: 50_000 });
    const takings = await conductorTakings(w.ravi, NOW, db);
    expect(takings).toMatchObject({ bookings: 2, seats: 2, takingsPaise: 100_000 });
    expect(takings.days).toHaveLength(7);
    expect(takings.days[6]).toEqual({ key: '2027-03-09', paise: 50_000 });

    const d = await conductorDashboard(w.ravi, NOW, db);
    expect(d.next?.id).toBe(w.tripId);
    expect(d.next).toMatchObject({ booked: 3, total: 12, quota: 1 });
    expect(d.upcoming.map((u) => u.id)).not.toContain(kumarsTrip);
    expect(d.manifest.map((m) => m.seatLabel).sort()).toEqual(['S1', 'S2', 'S5']);
  });
});

describe('customer', () => {
  it('puts the next ticket first, an enquiry that became a ticket once, and the last route to book again', async () => {
    const meena = await addUser(db, 'Meena', 'customer');
    const asha = await addUser(db, 'Asha K', 'customer');
    const ticketed = await enquiry(meena.id, { status: 'ticketed' });
    await sale({ by: w.team, labels: ['S1'], paise: 50_000, customerId: meena.id, enquiryId: ticketed });
    await enquiry(meena.id, { status: 'sent' });
    await sale({ by: w.team, labels: ['S2'], paise: 50_000, customerId: asha.id });
    const home = await customerHome(meena, NOW, db);
    expect(home.next?.kind).toBe('ticket');
    expect(home.upcoming.tickets).toHaveLength(0);
    expect(home.upcoming.enquiries).toHaveLength(1);
    expect(home.enquiryStatus.sent).toBe(1);
    expect([...home.upcoming.enquiries, ...home.earlier.enquiries].map((e) => e.id)).not.toContain(ticketed);
    expect(home.bookAgain).toEqual({ fromCity: 'Chennai', toCity: 'Madurai' });
  });

  it('has nothing for a new customer', async () => {
    const neo = await addUser(db, 'Neo', 'customer');
    const home = await customerHome(neo, NOW, db);
    expect(home).toMatchObject({ next: null, bookAgain: null, upcoming: { tickets: [], enquiries: [] } });
  });
});

describe('cards from steps 6 to 8', () => {
  it('are empty, not missing, with nothing to show', async () => {
    expect(await loadPaymentsToCheck(NOW, db)).toEqual({ count: 0, oldestAt: null, items: [] });
    expect(await loadCancellations(NOW, db)).toEqual({ week: 0, refundsPaise: 0 });
    expect(await loadAgentRanking(NOW, db)).toEqual([]);
    expect(await loadChatsWaiting(w.team, NOW, db)).toEqual({ count: 0, items: [] });
  });

  it('ranks agents by this month’s confirmed bookings', async () => {
    const selvam = await addUser(db, 'Selvam', 'agent');
    await sale({ by: w.team, labels: ['S1'], paise: 50_000, agentId: selvam.id });
    await sale({ by: w.team, labels: ['S2'], paise: 70_000, agentId: selvam.id });
    await sale({ by: w.team, labels: ['S3'], paise: 50_000 });
    expect(await loadAgentRanking(NOW, db)).toEqual([{ agentId: selvam.id, name: 'Selvam', bookings: 2, takingsPaise: 120_000, commissionPaise: 0 }]);
  });
});
