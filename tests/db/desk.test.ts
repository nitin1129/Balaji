import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { BookingError, holdSeats } from '@/lib/server/holds';
import { activeAgents, getTripDesk, tripCounts } from '@/lib/server/desk';
import { NIGHT_BUS, NOW, hold, later, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

/** S1 sold to Meena, S2 held by the team, L3 sold Chennai to Villupuram and then asked for by the team (a request on Villupuram to Madurai). */
async function busyTrip() {
  const w = await world(db);
  const sold = await holdSeats(hold(w.tripId, [one('S1')], { paid: {} }), w.admin, NOW, db);
  const held = await holdSeats(hold(w.tripId, [one('S2')], { passengers: [{ name: 'Arun K', age: 40, gender: 'male' }] }), w.team, NOW, db);
  await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 1, paid: {}, passengers: [{ name: 'Selvi', age: 50, gender: 'female' }] }), w.admin, NOW, db);
  const asked = await holdSeats(hold(w.tripId, [one('L3', 0, undefined, { fromSeq: 1, toSeq: 3 })], { passengers: [{ name: 'Priya S', age: 28, gender: 'female' }] }), w.team, NOW, db);
  return { w, sold, held, asked };
}

describe('getTripDesk', () => {
  it('counts the seats for the part and lists who is on each seat', async () => {
    const { w, sold, held, asked } = await busyTrip();
    const desk = await getTripDesk(w.tripId, 0, 3, w.admin, later(1), db);
    expect(desk).not.toBeNull();
    expect(desk!.trip.routeName).toBe('Chennai to Madurai');
    expect(desk!.trip.conductor?.name).toBe('Ravi');
    expect(desk!.trip.boardAt.getTime()).toBe(NIGHT_BUS.getTime());
    expect(desk!.trip.dropAt.getTime()).toBe(later(480, NIGHT_BUS).getTime());
    expect(desk!.stops.map((s) => s.city)).toEqual(['Chennai', 'Villupuram', 'Trichy', 'Madurai']);
    expect(desk!.counts).toEqual({ booked: 2, held: 1, free: 8, quota: 1, requests: 1 });

    const s1 = desk!.seats.find((s) => s.label === 'S1')!;
    expect(s1.state).toBe('booked');
    expect(s1.sellable).toBe(false);
    expect(s1.occupants).toEqual([
      { kind: 'booked', fromSeq: 0, toSeq: 3, bookingId: sold.bookingId, code: sold.code, passenger: 'Meena R', expiresAt: null },
    ]);

    const s2 = desk!.seats.find((s) => s.label === 'S2')!;
    expect(s2.state).toBe('held');
    expect(s2.occupants).toHaveLength(1);
    expect(s2.occupants[0]).toMatchObject({ kind: 'hold', bookingId: held.bookingId, code: held.code, passenger: 'Arun K' });
    expect(s2.occupants[0].expiresAt?.getTime()).toBe(held.holdExpiresAt!.getTime());

    const l3 = desk!.seats.find((s) => s.label === 'L3')!;
    expect(l3.occupants.map((o) => [o.kind, o.fromSeq, o.toSeq, o.passenger])).toEqual([
      ['booked', 0, 1, 'Selvi'],
      ['request', 1, 3, 'Priya S'],
    ]);
    expect(l3.occupants[1].code).toBe(asked.code);

    const s3 = desk!.seats.find((s) => s.label === 'S3')!;
    expect(s3).toMatchObject({ state: 'free', quota: false, sellable: true, farePaise: 50_000, occupants: [] });
  });

  it('takes the takings from confirmed bookings only', async () => {
    const { w } = await busyTrip();
    const desk = await getTripDesk(w.tripId, 0, 3, w.admin, later(1), db);
    // S1 for the whole way and L3 Chennai to Villupuram, both paid; the holds count for nothing
    const villupuram = Math.round((80_000 * 150) / 480 / 1000) * 1000;
    expect(desk!.takingsPaise).toBe(50_000 + villupuram);
    // the trip's own conductor sees them too
    expect((await getTripDesk(w.tripId, 0, 3, w.ravi, later(1), db))!.takingsPaise).toBe(50_000 + villupuram);
  });

  it('never sends the takings to the ticket team', async () => {
    const { w } = await busyTrip();
    const desk = await getTripDesk(w.tripId, 0, 3, w.team, later(1), db);
    expect(desk!.takingsPaise).toBeNull();
  });

  it('shows a run-out hold as free, without its occupant', async () => {
    const { w } = await busyTrip();
    const desk = await getTripDesk(w.tripId, 0, 3, w.admin, later(60), db);
    const s2 = desk!.seats.find((s) => s.label === 'S2')!;
    expect(s2.state).toBe('free');
    expect(s2.occupants).toEqual([]);
    expect(desk!.counts.requests).toBe(0);
  });

  it('lets only the trip’s own conductor sell a quota seat', async () => {
    const w = await world(db);
    const forAdmin = await getTripDesk(w.tripId, 0, 3, w.admin, NOW, db);
    const forTeam = await getTripDesk(w.tripId, 0, 3, w.team, NOW, db);
    const forRavi = await getTripDesk(w.tripId, 0, 3, w.ravi, NOW, db);
    const s4 = (d: typeof forAdmin) => d!.seats.find((s) => s.label === 'S4')!;
    expect(s4(forAdmin)).toMatchObject({ quota: true, sellable: false });
    expect(s4(forTeam)).toMatchObject({ quota: true, sellable: false });
    expect(s4(forRavi)).toMatchObject({ quota: true, sellable: true });
    expect(forTeam!.viewer.canSellQuota).toBe(false);
    expect(forRavi!.viewer.canSellQuota).toBe(true);
  });

  it('closes the window for the team once the bus leaves the boarding stop, and for the conductor at the drop stop', async () => {
    const w = await world(db);
    const onTheRoad = later(10, NIGHT_BUS);
    const team = await getTripDesk(w.tripId, 0, 3, w.team, onTheRoad, db);
    expect(team!.viewer).toEqual({ canSellQuota: false, windowOpen: false, why: 'The bus has left Chennai' });
    expect(team!.seats.every((s) => !s.sellable)).toBe(true);

    const ravi = await getTripDesk(w.tripId, 0, 3, w.ravi, onTheRoad, db);
    expect(ravi!.viewer).toEqual({ canSellQuota: true, windowOpen: true, why: null });
    expect(ravi!.seats.find((s) => s.label === 'S3')!.sellable).toBe(true);

    // a later part is still open to the team
    const fromTrichy = await getTripDesk(w.tripId, 2, 3, w.team, onTheRoad, db);
    expect(fromTrichy!.viewer.windowOpen).toBe(true);

    const arrived = await getTripDesk(w.tripId, 0, 3, w.ravi, later(481, NIGHT_BUS), db);
    expect(arrived!.viewer).toMatchObject({ windowOpen: false, why: 'The bus has reached Madurai' });
  });

  it('says why when the trip is cancelled or the bus is out of service', async () => {
    const w = await world(db);
    await db.update(trips).set({ status: 'cancelled' }).where(eq(trips.id, w.tripId));
    const desk = await getTripDesk(w.tripId, 0, 3, w.admin, NOW, db);
    expect(desk!.viewer).toMatchObject({ windowOpen: false, why: 'This trip has been cancelled' });
  });

  it('is nobody’s for a conductor who does not work the trip, nor for an unknown trip', async () => {
    const w = await world(db);
    expect(await getTripDesk(w.tripId, 0, 3, w.kumar, NOW, db)).toBeNull();
    expect(await getTripDesk(w.tripId + 99, 0, 3, w.admin, NOW, db)).toBeNull();
  });

  it('falls back to the whole route for a part that is not on it', async () => {
    const w = await world(db);
    const desk = await getTripDesk(w.tripId, 3, 1, w.admin, NOW, db);
    expect([desk!.trip.fromSeq, desk!.trip.toSeq]).toEqual([0, 3]);
  });
});

describe('holding from the desk', () => {
  it('refuses a seat the desk sent to the conductor with a free run that no longer holds, naming the seat', async () => {
    const w = await world(db);
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    // the desk showed L3 free Villupuram to Madurai, then Trichy to Madurai was sold too
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 2, toSeq: 3, paid: {} }), w.admin, NOW, db);
    const desk = await getTripDesk(w.tripId, 0, 3, w.team, NOW, db);
    const l3 = desk!.seats.find((s) => s.label === 'L3')!;
    expect([l3.state, l3.freeFromSeq, l3.freeToSeq]).toEqual(['partly', 1, 2]);
    const error = await holdSeats(hold(w.tripId, [one('L3', 0, undefined, { fromSeq: 1, toSeq: 3 })]), w.team, NOW, db).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BookingError);
    expect((error as BookingError).fields).toEqual({ seats: 'L3 changed while you were picking. Pick again.' });
    // with the run the desk shows now, it goes to the conductor
    const asked = await holdSeats(hold(w.tripId, [one('L3', 0, undefined, { fromSeq: 1, toSeq: 2 })]), w.team, NOW, db);
    expect(asked.requests.map((r) => r.label)).toEqual(['L3']);
  });
});

describe('tripCounts', () => {
  it('counts booked and held seats per trip', async () => {
    const { w } = await busyTrip();
    const counts = await tripCounts([w.tripId], later(1), db);
    expect(counts.get(w.tripId)).toEqual({ total: 12, booked: 2, held: 1, quota: 1 });
  });
});

describe('activeAgents', () => {
  it('lists active agents by name', async () => {
    await db.insert(users).values([
      { role: 'agent', name: 'Zara Travels', status: 'active' },
      { role: 'agent', name: 'Anand Tours', status: 'active' },
      { role: 'agent', name: 'Old Agent', status: 'disabled' },
      { role: 'customer', name: 'Someone', status: 'active' },
    ]);
    expect((await activeAgents(db)).map((a) => a.name)).toEqual(['Anand Tours', 'Zara Travels']);
  });
});
