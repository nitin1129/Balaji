import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buses, busPhotos, fares, routes, seatLegs, seats, stops, surcharges, trips } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { getTripSeatMap, TripMapError, type TripSeat } from '@/lib/server/seatmap';
import { searchTrips } from '@/lib/server/search';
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
async function addBus(code = 'bus_101', opts: { isActive?: boolean } = {}) {
  const [res] = await db.insert(buses).values({
    code,
    name: `Night Rider ${code}`,
    amenities: ['Blanket', 'Charging point'],
    isAc: true,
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

async function seatIdOf(busId: number, label: string) {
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

const byLabel = (list: TripSeat[]) => Object.fromEntries(list.map((s) => [s.label, s]));

describe('getTripSeatMap', () => {
  it('draws the whole bus for the asked part: trip, bus, stops with India-time instants, seats with fares', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    await db.insert(busPhotos).values([
      { busId, path: 'buses/1/second.jpg', sort: 1 },
      { busId, path: 'buses/1/cover.jpg', sort: 0 },
    ]);

    const map = await getTripSeatMap(tripId, 0, 2, NOW, db);
    expect(map.trip).toMatchObject({
      id: tripId,
      routeId,
      routeName: 'Chennai to Madurai',
      fromSeq: 0,
      toSeq: 2,
      departAt: NIGHT_BUS,
      boardAt: NIGHT_BUS,
      dropAt: new Date(NIGHT_BUS.getTime() + 480 * MIN),
      durationMin: 480,
      surchargePercent: 0,
      surchargeName: null,
    });
    expect(map.bus).toMatchObject({
      id: busId,
      code: 'bus_101',
      name: 'Night Rider bus_101',
      typeLine: 'AC Seater + Sleeper 2+1',
      amenities: ['Blanket', 'Charging point'],
      photos: ['buses/1/cover.jpg', 'buses/1/second.jpg'],
      decks: { lower: { rows: 4, cols: 4 }, upper: { rows: 2, cols: 3 } },
    });
    expect(map.stops.map((s) => [s.seq, s.city, s.point])).toEqual([
      [0, 'Chennai', 'Koyambedu'],
      [1, 'Trichy', 'Central bus stand'],
      [2, 'Madurai', 'Mattuthavani'],
    ]);
    expect(map.stops[1].at).toEqual(new Date(NIGHT_BUS.getTime() + 330 * MIN));

    const s = byLabel(map.seats);
    expect(map.seats).toHaveLength(8);
    expect(s.L1).toMatchObject({ kind: 'sleeper', deck: 'lower', row: 0, col: 0, isDouble: false, seatClass: 'sleeper_lower', state: 'free', farePaise: 80_000 });
    expect(s.U2).toMatchObject({ isDouble: true, seatClass: 'sleeper_upper', state: 'free', farePaise: 70_000 });
    expect(s.S1).toMatchObject({ kind: 'seater', seatClass: 'seater', state: 'free', farePaise: 50_000 });
    expect(typeof s.S1.id).toBe('number');
  });

  it('never offers a quota seat: it is "quota" with no fare, whatever its legs', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    const s = byLabel((await getTripSeatMap(tripId, 0, 2, NOW, db)).seats);
    expect(s.S4.state).toBe('quota');
    expect(s.S4.farePaise).toBeNull();
  });

  it('says booked, held, or partly free with the city names, for the asked part only', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    const later = new Date(NOW.getTime() + 15 * MIN);
    const earlier = new Date(NOW.getTime() - MIN);
    await db.insert(seatLegs).values([
      // L1 taken Chennai to Trichy: free from Trichy
      { tripId, seatId: await seatIdOf(busId, 'L1'), fromSeq: 0, toSeq: 1, kind: 'booked' },
      // U1 taken Trichy to Madurai: free until Trichy
      { tripId, seatId: await seatIdOf(busId, 'U1'), fromSeq: 1, toSeq: 2, kind: 'booked' },
      // L2 taken the whole way
      { tripId, seatId: await seatIdOf(busId, 'L2'), fromSeq: 0, toSeq: 2, kind: 'booked' },
      // S1 held by staff right now; S2 a live request; S3's hold ran out a minute ago
      { tripId, seatId: await seatIdOf(busId, 'S1'), fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: later },
      { tripId, seatId: await seatIdOf(busId, 'S2'), fromSeq: 0, toSeq: 2, kind: 'request', expiresAt: later },
      { tripId, seatId: await seatIdOf(busId, 'S3'), fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: earlier },
    ]);

    const whole = byLabel((await getTripSeatMap(tripId, 0, 2, NOW, db)).seats);
    expect(whole.L1).toMatchObject({ state: 'partly', freeFromCity: 'Trichy', freeToCity: 'Madurai', freeFromSeq: 1, freeToSeq: 2, farePaise: 80_000 });
    expect(whole.U1).toMatchObject({ state: 'partly', freeFromCity: 'Chennai', freeToCity: 'Trichy', farePaise: 70_000 });
    expect(whole.L2).toMatchObject({ state: 'booked', farePaise: null });
    expect(whole.L2.freeFromCity).toBeUndefined();
    expect(whole.S1).toMatchObject({ state: 'held', farePaise: null });
    expect(whole.S2.state).toBe('held');
    expect(whole.S3).toMatchObject({ state: 'free', farePaise: 50_000 });

    // Trichy to Madurai (on the 26th): L1 is simply free there, U1 is booked
    const second = byLabel((await getTripSeatMap(tripId, 1, 2, NOW, db)).seats);
    expect(second.L1.state).toBe('free');
    expect(second.U1.state).toBe('booked');
  });

  it('prices by the boarding date, the same as the search card says for that part', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);
    await db.insert(surcharges).values({ name: 'Pongal rush', percent: 20, dateFrom: '2026-11-26', dateTo: '2026-11-26' });

    // boards Trichy at 03:00 on the 26th: ₹500 × 150 / 480 = ₹160, +20% = ₹192
    const trichy = await getTripSeatMap(tripId, 1, 2, NOW, db);
    expect(byLabel(trichy.seats).S1.farePaise).toBe(19_200);
    expect(trichy.trip).toMatchObject({ surchargePercent: 20, surchargeName: 'Pongal rush' });
    // boards Chennai on the 25th: no surcharge
    const chennai = await getTripSeatMap(tripId, 0, 1, NOW, db);
    expect(byLabel(chennai.seats).S1.farePaise).toBe(34_000);
    expect(chennai.trip.surchargePercent).toBe(0);

    // the cheapest free seat on the map is the card's "from" price, part for part
    const cases: [number, number, string, string, string][] = [
      [1, 2, 'Trichy', 'Madurai', '2026-11-26'],
      [0, 2, 'Chennai', 'Madurai', '2026-11-25'],
      [0, 1, 'Chennai', 'Trichy', '2026-11-25'],
    ];
    for (const [from, to, fromCity, toCity, date] of cases) {
      const [card] = await searchTrips({ from: fromCity, to: toCity, istDate: date }, NOW, db);
      const map = await getTripSeatMap(card.tripId, card.fromSeq, card.toSeq, NOW, db);
      expect([card.fromSeq, card.toSeq]).toEqual([from, to]);
      const cheapest = Math.min(...map.seats.filter((x) => x.state === 'free' && x.farePaise !== null).map((x) => x.farePaise!));
      expect(cheapest).toBe(card.fareFrom);
    }
  });

  it('throws a readable error for a bad part, a gone, cancelled or departed trip, or a bus out of service', async () => {
    const busId = await addBus();
    const routeId = await addRoute();
    const tripId = await addTrip(busId, routeId);

    await expect(getTripSeatMap(tripId, 2, 2, NOW, db)).rejects.toThrow(TripMapError);
    await expect(getTripSeatMap(tripId, 2, 0, NOW, db)).rejects.toThrow(/before/i);
    await expect(getTripSeatMap(tripId, 0, 7, NOW, db)).rejects.toThrow(/not on this bus's route/i);
    await expect(getTripSeatMap(tripId, Number.NaN, 2, NOW, db)).rejects.toThrow(TripMapError);
    await expect(getTripSeatMap(tripId + 99, 0, 2, NOW, db)).rejects.toThrow(/could not find this bus/i);

    const cancelled = await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + 86_400_000), 'cancelled');
    await expect(getTripSeatMap(cancelled, 0, 2, NOW, db)).rejects.toThrow(/cancelled/i);
    const departed = await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + 2 * 86_400_000), 'departed');
    await expect(getTripSeatMap(departed, 0, 2, NOW, db)).rejects.toThrow(/already left/i);

    // the bus passed Chennai already but not Trichy: Chennai is gone, Trichy still fine
    const onTheWay = new Date(NIGHT_BUS.getTime() + 60 * MIN);
    await expect(getTripSeatMap(tripId, 0, 2, onTheWay, db)).rejects.toThrow(/already left Chennai/i);
    await expect(getTripSeatMap(tripId, 1, 2, onTheWay, db)).resolves.toBeTruthy();

    // ruling: a bus out of service runs no trips
    const parked = await addBus('bus_102', { isActive: false });
    const parkedTrip = await addTrip(parked, routeId);
    await expect(getTripSeatMap(parkedTrip, 0, 2, NOW, db)).rejects.toThrow(/This bus is not running/);
  });

  it('still serves the scheduled trips of a route that is not in use', async () => {
    const busId = await addBus();
    const routeId = await addRoute(false);
    const tripId = await addTrip(busId, routeId);
    await expect(getTripSeatMap(tripId, 0, 2, NOW, db)).resolves.toMatchObject({ trip: { id: tripId } });
  });
});
