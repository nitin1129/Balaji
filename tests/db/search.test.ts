import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buses, busPhotos, fares, routes, seatLegs, seats, stops, surcharges, trips } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { listCities, searchTrips } from '@/lib/server/search';
import { saveSettings } from '@/lib/server/settings';
import { users } from '@/lib/db/schema';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const NOW = new Date('2026-11-24T06:30:00Z'); // noon in India, Tue 24 Nov
const MIN = 60_000;
/** 21:30 in India on Wed 25 Nov: it reaches Trichy at 03:00 on Thu 26 Nov. */
const NIGHT_BUS = new Date('2026-11-25T16:00:00Z');

/** A bus with one of each kind of berth and four seats; S4 is kept as quota. */
async function addBus(code = 'bus_101', opts: { isAc?: boolean; isActive?: boolean } = {}) {
  const [res] = await db.insert(buses).values({
    code,
    name: `Night Rider ${code}`,
    amenities: ['Blanket', 'Charging point'],
    isAc: opts.isAc ?? true,
    isActive: opts.isActive ?? true,
    busType: 'seater_sleeper',
    seatPattern: '2+1',
  });
  const busId = Number(res.insertId);
  await db.insert(seats).values([
    { busId, label: 'L1', kind: 'sleeper', deck: 'lower', row: 0, col: 0 },
    { busId, label: 'L2', kind: 'sleeper', deck: 'lower', row: 0, col: 2, isDouble: true },
    { busId, label: 'U1', kind: 'sleeper', deck: 'upper', row: 0, col: 0 },
    { busId, label: 'U2', kind: 'sleeper', deck: 'upper', row: 0, col: 2, isDouble: true },
    { busId, label: 'S1', kind: 'seater', deck: 'lower', row: 2, col: 2 },
    { busId, label: 'S2', kind: 'seater', deck: 'lower', row: 2, col: 3 },
    { busId, label: 'S3', kind: 'seater', deck: 'lower', row: 3, col: 2 },
    { busId, label: 'S4', kind: 'seater', deck: 'lower', row: 3, col: 3, isQuota: true },
  ]);
  return busId;
}

async function seatId(busId: number, label: string) {
  const all = await db.select({ id: seats.id, busId: seats.busId, label: seats.label }).from(seats);
  return all.find((s) => s.busId === busId && s.label === label)!.id;
}

/** Chennai (Koyambedu) 0 min, Trichy (Central) 5 h 30, Madurai (Mattuthavani) 8 h; seater ₹500, berths ₹800 / ₹700. */
async function addRoute(isActive = true) {
  const [res] = await db.insert(routes).values({ name: 'Chennai to Madurai', isActive });
  const routeId = Number(res.insertId);
  await db.insert(stops).values([
    { routeId, seq: 0, city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
    { routeId, seq: 1, city: 'Trichy', point: 'Central bus stand', minutesFromStart: 330 },
    { routeId, seq: 2, city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 480 },
  ]);
  await db.insert(fares).values([
    { routeId, fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 50_000 },
    { routeId, fromSeq: 0, toSeq: 2, seatClass: 'sleeper_lower', amountPaise: 80_000 },
    { routeId, fromSeq: 0, toSeq: 2, seatClass: 'sleeper_upper', amountPaise: 70_000 },
  ]);
  return routeId;
}

async function addTrip(busId: number, routeId: number, departAt = NIGHT_BUS, status: 'scheduled' | 'cancelled' | 'departed' = 'scheduled') {
  const [res] = await db.insert(trips).values({ busId, routeId, departAt, status });
  return Number(res.insertId);
}

const q = (from: string, to: string, istDate: string) => ({ from, to, istDate });

describe('searchTrips', () => {
  it('finds a bus whatever the case and spacing of the cities, with its times, points, seats and fare', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    await db.insert(busPhotos).values([
      { busId, path: 'buses/1/second.jpg', sort: 1 },
      { busId, path: 'buses/1/cover.jpg', sort: 0 },
    ]);

    const found = await searchTrips(q('  chennai ', 'MADURAI', '2026-11-25'), NOW, db);
    expect(found).toHaveLength(1);
    const r = found[0];
    expect(r.tripId).toBe(tripId);
    expect(r.bus).toEqual({
      code: 'bus_101',
      name: 'Night Rider bus_101',
      typeLine: 'AC Seater + Sleeper 2+1',
      amenities: ['Blanket', 'Charging point'],
      coverPath: 'buses/1/cover.jpg',
      isAc: true,
      busType: 'seater_sleeper',
    });
    expect([r.fromSeq, r.toSeq]).toEqual([0, 2]);
    expect([r.fromPoint, r.toPoint]).toEqual(['Koyambedu', 'Mattuthavani']);
    expect(r.departAt).toEqual(NIGHT_BUS);
    expect(r.arriveAt).toEqual(new Date(NIGHT_BUS.getTime() + 480 * MIN));
    expect(r.durationMin).toBe(480);
    // S4 is quota, so three seats; L1 and U1 are single berths
    expect(r.free).toEqual({ seater: 3, sleeper_lower: 2, sleeper_upper: 2, singles: 2, partly: 0 });
    expect(r.fareFrom).toBe(50_000);
    expect(r.surchargePercent).toBe(0);
    expect(r.surchargeName).toBeNull();
  });

  it('gives nothing, and never errors, for the wrong direction, the same city or a city we do not serve', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    await addTrip(busId, routeId);
    await expect(searchTrips(q('Madurai', 'Chennai', '2026-11-25'), NOW, db)).resolves.toEqual([]);
    await expect(searchTrips(q('Trichy', 'Chennai', '2026-11-26'), NOW, db)).resolves.toEqual([]);
    await expect(searchTrips(q('Chennai', ' chennai', '2026-11-25'), NOW, db)).resolves.toEqual([]);
    await expect(searchTrips(q('Chennai', 'Ooty', '2026-11-25'), NOW, db)).resolves.toEqual([]);
    await expect(searchTrips(q('', '', ''), NOW, db)).resolves.toEqual([]);
    await expect(searchTrips(q('Chennai', 'Madurai', 'tomorrow'), NOW, db)).resolves.toEqual([]);
  });

  it('lists a trip under the India date it reaches the boarding stop: 21:30 from Chennai is Trichy the next day', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);

    await expect(searchTrips(q('Trichy', 'Madurai', '2026-11-25'), NOW, db)).resolves.toEqual([]);
    const next = await searchTrips(q('Trichy', 'Madurai', '2026-11-26'), NOW, db);
    expect(next.map((r) => r.tripId)).toEqual([tripId]);
    expect(next[0].departAt).toEqual(new Date('2026-11-25T21:30:00Z')); // 03:00 on 26 Nov in India
    expect(next[0].durationMin).toBe(150);
    expect(next[0].fromPoint).toBe('Central bus stand');
    // a part with no fare row of its own is priced in proportion: ₹500 × 150 / 480, to the nearest ₹10
    expect(next[0].fareFrom).toBe(16_000);

    // and the same trip still shows for Chennai on the 25th
    const fromChennai = await searchTrips(q('Chennai', 'Trichy', '2026-11-25'), NOW, db);
    expect(fromChennai.map((r) => r.tripId)).toEqual([tripId]);
  });

  it('counts a seat booked on an overlapping part as gone, but free on a part that does not overlap', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    await db.insert(seatLegs).values([
      { tripId, seatId: await seatId(busId, 'L1'), fromSeq: 0, toSeq: 1, kind: 'booked' },
      { tripId, seatId: await seatId(busId, 'S1'), fromSeq: 1, toSeq: 2, kind: 'booked' },
      // a hold still running counts; one that ran out does not
      { tripId, seatId: await seatId(busId, 'U1'), fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: new Date(NOW.getTime() + 10 * MIN) },
      { tripId, seatId: await seatId(busId, 'U2'), fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: new Date(NOW.getTime() - MIN) },
    ]);

    // L1 (gone to Trichy) and S1 (gone from Trichy) are partly free for the whole way; U1 is held
    const [whole] = await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db);
    expect(whole.free).toEqual({ seater: 2, sleeper_lower: 1, sleeper_upper: 1, singles: 0, partly: 2 });

    const [first] = await searchTrips(q('Chennai', 'Trichy', '2026-11-25'), NOW, db);
    expect(first.free).toEqual({ seater: 3, sleeper_lower: 1, sleeper_upper: 1, singles: 0, partly: 0 });

    const [second] = await searchTrips(q('Trichy', 'Madurai', '2026-11-26'), NOW, db);
    expect(second.free).toEqual({ seater: 2, sleeper_lower: 2, sleeper_upper: 1, singles: 1, partly: 0 });
  });

  it('never counts a quota seat as free, even when nothing is booked', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    await addTrip(busId, routeId);
    await db.update(seats).set({ isQuota: true });
    const [r] = await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db);
    expect(r.free).toEqual({ seater: 0, sleeper_lower: 0, sleeper_upper: 0, singles: 0, partly: 0 });
  });

  it('hides cancelled and departed trips and trips already past the boarding stop', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    await addTrip(busId, routeId, NIGHT_BUS, 'cancelled');
    await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + 60 * MIN), 'departed');
    const live = await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + 120 * MIN));
    expect((await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db)).map((r) => r.tripId)).toEqual([live]);

    // once the bus has passed Chennai it no longer shows for Chennai, but still does for Trichy
    const late = new Date(NIGHT_BUS.getTime() + 130 * MIN);
    await expect(searchTrips(q('Chennai', 'Madurai', '2026-11-25'), late, db)).resolves.toEqual([]);
    expect(await searchTrips(q('Trichy', 'Madurai', '2026-11-26'), late, db)).toHaveLength(1);
  });

  it('hides every trip of a bus taken out of service: "Kept here, but not offered to passengers"', async () => {
    const busId = await addBus('bus_101');
    const other = await addBus('bus_102');
    const routeId = await addRoute();
    await addTrip(busId, routeId);
    const shown = await addTrip(other, routeId);
    await db.update(buses).set({ isActive: false }).where(eq(buses.id, busId));
    expect((await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db)).map((r) => r.tripId)).toEqual([shown]);
  });

  it('still shows the scheduled trips of a route that is not in use: "Trips already scheduled still run"', async () => {
    const busId = await addBus();
    const routeId = await addRoute(false);
    const tripId = await addTrip(busId, routeId);
    expect((await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db)).map((r) => r.tripId)).toEqual([tripId]);
  });

  it('adds the surcharge for the trip date to the lowest fare and reports its percent', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    await addTrip(busId, routeId);
    await db.insert(surcharges).values([
      { name: 'Karthigai Deepam', percent: 20, dateFrom: '2026-11-25', dateTo: '2026-11-25' },
      { name: 'Last year', percent: 50, dateFrom: '2025-11-25', dateTo: '2025-11-25' },
      { name: 'Switched off', percent: 90, isActive: false },
    ]);
    const [r] = await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db);
    expect(r.fareFrom).toBe(60_000);
    expect(r.surchargePercent).toBe(20);
    expect(r.surchargeName).toBe('Karthigai Deepam');
  });

  it('applies a surcharge by the India date the passenger boards, not the date the bus left its first stop', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    await addTrip(busId, routeId); // leaves Chennai 21:30 on 25 Nov, Trichy 03:00 on 26 Nov
    await db.insert(surcharges).values({ name: 'Pongal rush', percent: 20, dateFrom: '2026-11-26', dateTo: '2026-11-26' });

    const [fromTrichy] = await searchTrips(q('Trichy', 'Madurai', '2026-11-26'), NOW, db);
    expect(fromTrichy.surchargePercent).toBe(20);
    expect(fromTrichy.surchargeName).toBe('Pongal rush');
    expect(fromTrichy.fareFrom).toBe(19_200); // ₹160 + 20%

    const [fromChennai] = await searchTrips(q('Chennai', 'Trichy', '2026-11-25'), NOW, db);
    expect(fromChennai.surchargePercent).toBe(0);
    expect(fromChennai.surchargeName).toBeNull();
  });

  it('prices from the cheapest class with a free seat, and is null when the route has no fares', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    // every seat sold: the fare is then the cheapest class the bus has
    for (const label of ['S1', 'S2', 'S3']) {
      await db.insert(seatLegs).values({ tripId, seatId: await seatId(busId, label), fromSeq: 0, toSeq: 2, kind: 'booked' });
    }
    const [r] = await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db);
    expect(r.fareFrom).toBe(70_000);
    expect(r.free.partly).toBe(0);

    await db.delete(fares);
    const [none] = await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db);
    expect(none.fareFrom).toBeNull();
  });

  it('sorts by the time each bus reaches the boarding stop, and works across several routes and buses', async () => {
    const a = await addBus('bus_101');
    const b = await addBus('bus_102', { isAc: false });
    const routeA = await addRoute();
    // a second route that boards at Chennai two hours into its run
    const [res] = await db.insert(routes).values({ name: 'Vellore to Madurai' });
    const routeB = Number(res.insertId);
    await db.insert(stops).values([
      { routeId: routeB, seq: 0, city: 'Vellore', point: 'New bus stand', minutesFromStart: 0 },
      { routeId: routeB, seq: 1, city: 'Chennai', point: 'Guindy', minutesFromStart: 120 },
      { routeId: routeB, seq: 2, city: 'Madurai', point: 'Periyar', minutesFromStart: 600 },
    ]);
    const late = await addTrip(a, routeA, new Date('2026-11-25T17:00:00Z')); // 22:30 from Chennai
    const early = await addTrip(b, routeB, new Date('2026-11-25T13:30:00Z')); // 21:00 from Chennai
    const found = await searchTrips(q('Chennai', 'Madurai', '2026-11-25'), NOW, db);
    expect(found.map((r) => r.tripId)).toEqual([early, late]);
    expect(found[0]).toMatchObject({ fromSeq: 1, toSeq: 2, fromPoint: 'Guindy', durationMin: 480, fareFrom: null });
    expect(found[0].bus).toMatchObject({ code: 'bus_102', isAc: false, coverPath: null });
  });
});

describe('listCities', () => {
  it('keeps a route not in use only for trips of buses in service that may still be on their way', async () => {
    const busId = await addBus();
    const [res] = await db.insert(routes).values({ name: 'Ooty run', isActive: false });
    const routeId = Number(res.insertId);
    await db.insert(stops).values([
      { routeId, seq: 0, city: 'Coimbatore', point: 'Gandhipuram', minutesFromStart: 0 },
      { routeId, seq: 1, city: 'Ooty', point: 'Central', minutesFromStart: 180 },
    ]);
    // left two hours ago on a three-hour run: still on its way
    const tripId = await addTrip(busId, routeId, new Date(NOW.getTime() - 120 * MIN));
    await expect(listCities(db, NOW)).resolves.toEqual(['Coimbatore', 'Ooty']);
    // left four hours ago: it has arrived
    await db.update(trips).set({ departAt: new Date(NOW.getTime() - 240 * MIN) }).where(eq(trips.id, tripId));
    await expect(listCities(db, NOW)).resolves.toEqual([]);
    // back to the future, but the bus is out of service
    await db.update(trips).set({ departAt: NIGHT_BUS }).where(eq(trips.id, tripId));
    await db.update(buses).set({ isActive: false });
    await expect(listCities(db, NOW)).resolves.toEqual([]);
  });

  it('lists every city on a route in use once, tidied and A to Z', async () => {
    await addRoute();
    const [res] = await db.insert(routes).values({ name: 'Old', isActive: false });
    await db.insert(stops).values([
      { routeId: Number(res.insertId), seq: 0, city: 'Ooty', point: 'Stand', minutesFromStart: 0 },
      { routeId: Number(res.insertId), seq: 1, city: 'chennai ', point: 'Stand', minutesFromStart: 60 },
    ]);
    await expect(listCities(db, NOW)).resolves.toEqual(['Chennai', 'Madurai', 'Trichy']);
  });

  it('keeps the cities of a route not in use while it still has trips to come', async () => {
    const busId = await addBus();
    const [res] = await db.insert(routes).values({ name: 'Ooty run', isActive: false });
    const routeId = Number(res.insertId);
    await db.insert(stops).values([
      { routeId, seq: 0, city: 'Coimbatore', point: 'Gandhipuram', minutesFromStart: 0 },
      { routeId, seq: 1, city: 'Ooty', point: 'Central', minutesFromStart: 180 },
    ]);
    const tripId = await addTrip(busId, routeId);
    await expect(listCities(db, NOW)).resolves.toEqual(['Coimbatore', 'Ooty']);
    await db.update(trips).set({ status: 'cancelled' }).where(eq(trips.id, tripId));
    await expect(listCities(db, NOW)).resolves.toEqual([]);
  });
});

describe('days to book ahead', () => {
  it('finds nothing past the days set, and finds the last day itself', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    // Tue 24 Nov + 30 days is Thu 24 Dec; a bus on 24 Dec and one on 25 Dec
    await addTrip(busId, routeId, new Date('2026-12-24T16:00:00Z'));
    await addTrip(busId, routeId, new Date('2026-12-25T16:00:00Z'));
    const [a] = await db.insert(users).values({ role: 'admin', name: 'Owner', status: 'active' });
    expect(await searchTrips(q('Chennai', 'Madurai', '2026-12-25'), NOW, db)).toHaveLength(1);
    await saveSettings({ bookAheadDays: 30 }, Number(a.insertId), db);
    expect(await searchTrips(q('Chennai', 'Madurai', '2026-12-24'), NOW, db)).toHaveLength(1);
    expect(await searchTrips(q('Chennai', 'Madurai', '2026-12-25'), NOW, db)).toHaveLength(0);
  });
});
