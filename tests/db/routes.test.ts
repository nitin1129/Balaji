import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { activityLog, buses, fares, routes, seatLegs, seats, stops, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { parseActivityData } from '@/lib/server/activity';
import {
  RouteError,
  copyReversedFares,
  createReturnRoute,
  createRoute,
  duplicateRoute,
  faresHelp,
  getRoute,
  listCities,
  listRoutes,
  routesStartingAt,
  saveRoute,
  type StopInput,
} from '@/lib/server/routes';
import { recentActivity } from '@/lib/server/overview';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function addAdmin() {
  const [res] = await db.insert(users).values({ role: 'admin', name: 'Owner', email: 'owner@bustickets.local', status: 'active' });
  return Number(res.insertId);
}

async function addBus(code: string) {
  const [res] = await db.insert(buses).values({ code, name: `Bus ${code}`, amenities: [] });
  const busId = Number(res.insertId);
  const [seat] = await db.insert(seats).values({ busId, label: 'S1', kind: 'seater', deck: 'lower', row: 0, col: 0 });
  return { busId, seatId: Number(seat.insertId) };
}

const FUTURE = new Date('2099-01-01T15:30:00Z');
const PAST = new Date('2001-01-01T15:30:00Z');

async function addTrip(busId: number, routeId: number, departAt: Date, status: 'scheduled' | 'cancelled' = 'scheduled') {
  const [res] = await db.insert(trips).values({ busId, routeId, departAt, status });
  return Number(res.insertId);
}

/** A booked seat on a trip from one stop (by seq) to another. */
async function book(tripId: number, seatId: number, fromSeq: number, toSeq: number) {
  await db.insert(seatLegs).values({ tripId, seatId, fromSeq, toSeq, kind: 'booked' });
}

const CHENNAI_MADURAI: StopInput[] = [
  { city: '  chennai ', point: ' Koyambedu   (CMBT) ', minutesFromStart: 0 },
  { city: 'TRICHY', point: 'Central Bus Stand', minutesFromStart: 300 },
  { city: 'madurai', point: 'Mattuthavani', minutesFromStart: 480 },
];

/** The route's stops as saved: [seq, city, point, minutes]. */
async function savedStops(routeId: number) {
  const rows = await db.select().from(stops).where(eq(stops.routeId, routeId)).orderBy(asc(stops.seq));
  return rows.map((s) => [s.seq, s.city, s.point, s.minutesFromStart]);
}

/** The editor sends every stop back with its id: start from what getRoute gives. */
async function asInput(routeId: number): Promise<StopInput[]> {
  const route = await getRoute(routeId, db);
  return route!.stops.map((s) => ({ id: s.id, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart }));
}

async function caught(promise: Promise<unknown>): Promise<RouteError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(RouteError);
  return error as RouteError;
}

describe('createRoute', () => {
  it('saves the stops in order with tidy, title-cased cities and logs create_route', async () => {
    const owner = await addAdmin();
    const id = await createRoute({ name: '  Chennai to Madurai  ', stops: CHENNAI_MADURAI }, owner, db);

    expect(await savedStops(id)).toEqual([
      [0, 'Chennai', 'Koyambedu (CMBT)', 0],
      [1, 'Trichy', 'Central Bus Stand', 300],
      [2, 'Madurai', 'Mattuthavani', 480],
    ]);
    const route = await getRoute(id, db);
    expect(route).toMatchObject({ id, name: 'Chennai to Madurai', isActive: true, bookedUpTo: null });
    expect(route!.stops.map((s) => s.city)).toEqual(['Chennai', 'Trichy', 'Madurai']);

    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'create_route'));
    expect(log).toMatchObject({ userId: owner, entity: 'route', entityId: id });
    expect(parseActivityData(log.data)).toEqual({ name: 'Chennai to Madurai', stops: 3 });
  });

  it('names the route after its first and last cities when no name is typed', async () => {
    const owner = await addAdmin();
    const id = await createRoute({ name: '   ', stops: CHENNAI_MADURAI }, owner, db);
    expect((await getRoute(id, db))!.name).toBe('Chennai to Madurai');
  });

  it('refuses times that do not keep increasing, saying which stop and what it must follow', async () => {
    const owner = await addAdmin();
    const stopsIn = CHENNAI_MADURAI.map((s, i) => ({ ...s, minutesFromStart: [0, 300, 200][i] }));
    const error = await caught(createRoute({ name: 'Chennai to Madurai', stops: stopsIn }, owner, db));
    expect(error.fields).toEqual({ 'stop.2.minutes': 'Make this later than Trichy (5 h)' });
    expect(await db.select().from(routes)).toHaveLength(0);
  });

  it('refuses a first stop that is not at the start', async () => {
    const owner = await addAdmin();
    const stopsIn = CHENNAI_MADURAI.map((s, i) => ({ ...s, minutesFromStart: [30, 300, 480][i] }));
    const error = await caught(createRoute({ name: 'Chennai to Madurai', stops: stopsIn }, owner, db));
    expect(error.fields).toEqual({ 'stop.0.minutes': 'The first stop is where the route starts, at 0 h 0 min' });
  });

  it('refuses fewer than two stops', async () => {
    const owner = await addAdmin();
    const error = await caught(createRoute({ name: 'Chennai', stops: CHENNAI_MADURAI.slice(0, 1) }, owner, db));
    expect(error.fields).toEqual({ stops: 'A route needs at least two stops: where it starts and where it ends' });
    await expect(createRoute({ name: 'Nowhere', stops: [] }, owner, db)).rejects.toThrow('at least two stops');
    expect(await db.select().from(routes)).toHaveLength(0);
  });

  it('asks for every missing city and point, and refuses the same stop twice', async () => {
    const owner = await addAdmin();
    const error = await caught(
      createRoute(
        {
          name: 'Chennai to Madurai',
          stops: [
            { city: ' ', point: 'Koyambedu', minutesFromStart: 0 },
            { city: 'Trichy', point: '  ', minutesFromStart: 300 },
            { city: 'madurai', point: 'Mattuthavani', minutesFromStart: 480 },
            { city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 500 },
          ],
        },
        owner,
        db,
      ),
    );
    expect(error.fields).toEqual({
      'stop.0.city': 'Type the city',
      'stop.1.point': 'Type the boarding or drop point',
      'stop.3.point': 'Madurai, Mattuthavani is already stop 3',
    });
  });

  it('lets one city have two points (Chennai, then Perungalathur)', async () => {
    const owner = await addAdmin();
    const id = await createRoute(
      {
        name: 'Chennai to Madurai',
        stops: [
          { city: 'Chennai', point: 'Koyambedu (CMBT)', minutesFromStart: 0 },
          { city: 'Chennai', point: 'Perungalathur', minutesFromStart: 45 },
          { city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 510 },
        ],
      },
      owner,
      db,
    );
    expect(await savedStops(id)).toHaveLength(3);
  });

  it('refuses a name another route already has', async () => {
    const owner = await addAdmin();
    await createRoute({ name: 'Chennai to Madurai', stops: CHENNAI_MADURAI }, owner, db);
    const error = await caught(createRoute({ name: 'chennai to madurai', stops: CHENNAI_MADURAI }, owner, db));
    expect(error.fields).toEqual({ name: 'There is already a route called Chennai to Madurai' });
  });
});

describe('saveRoute', () => {
  async function chennaiMadurai() {
    const owner = await addAdmin();
    const id = await createRoute({ name: 'Chennai to Madurai', stops: CHENNAI_MADURAI }, owner, db);
    return { owner, id };
  }

  it('renames the route, edits points and logs update_route with what changed', async () => {
    const { owner, id } = await chennaiMadurai();
    const input = await asInput(id);
    input[1].point = 'Chathiram Bus Stand';
    await saveRoute(id, { name: 'Chennai to Madurai via Trichy', isActive: true, stops: input }, owner, db);

    expect((await getRoute(id, db))!.name).toBe('Chennai to Madurai via Trichy');
    expect((await savedStops(id))[1]).toEqual([1, 'Trichy', 'Chathiram Bus Stand', 300]);
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'update_route'));
    expect(log).toMatchObject({ userId: owner, entity: 'route', entityId: id });
    expect(parseActivityData(log.data)).toEqual({ name: 'Chennai to Madurai via Trichy', changed: ['name', 'stops'], isActive: true });
  });

  it('logs nothing when nothing changed', async () => {
    const { owner, id } = await chennaiMadurai();
    await saveRoute(id, { name: 'Chennai to Madurai', isActive: true, stops: await asInput(id) }, owner, db);
    expect(await db.select().from(activityLog).where(eq(activityLog.action, 'update_route'))).toHaveLength(0);
  });

  it('reorders, adds and removes stops on a route with no bookings, renumbering from 0 and moving its fares along', async () => {
    const { owner, id } = await chennaiMadurai();
    await db.insert(fares).values([
      { routeId: id, fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 90000 },
      { routeId: id, fromSeq: 1, toSeq: 2, seatClass: 'seater', amountPaise: 40000 },
      { routeId: id, fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 60000 },
    ]);
    const [chennai, trichy, madurai] = await asInput(id);
    await saveRoute(
      id,
      {
        name: 'Chennai to Madurai',
        isActive: true,
        stops: [
          chennai,
          { city: 'villupuram', point: 'New Bus Stand', minutesFromStart: 150 },
          { ...madurai, minutesFromStart: 470 },
          // Trichy is dropped
        ],
      },
      owner,
      db,
    );
    expect(await savedStops(id)).toEqual([
      [0, 'Chennai', 'Koyambedu (CMBT)', 0],
      [1, 'Villupuram', 'New Bus Stand', 150],
      [2, 'Madurai', 'Mattuthavani', 470],
    ]);
    expect(trichy.id).toBeDefined();
    // Chennai to Madurai kept its fare (now 0 to 2); the fares to and from Trichy went with it
    const left = await db.select().from(fares).where(eq(fares.routeId, id));
    expect(left.map((f) => [f.fromSeq, f.toSeq, f.amountPaise])).toEqual([[0, 2, 90000]]);
  });

  it('refuses to remove a stop that booked seats rely on, naming it and how many trips', async () => {
    const { owner, id } = await chennaiMadurai();
    const { busId, seatId } = await addBus('bus_101');
    for (const day of [1, 2, 3]) {
      const trip = await addTrip(busId, id, new Date(FUTURE.getTime() + day * 86_400_000));
      await book(trip, seatId, 0, 1);
    }
    expect((await getRoute(id, db))!.bookedUpTo).toBe(1);

    const [chennai, , madurai] = await asInput(id);
    const error = await caught(saveRoute(id, { name: 'Chennai to Madurai', isActive: true, stops: [chennai, madurai] }, owner, db));
    expect(error.message).toBe('Trichy has bookings on 3 trips, so it can’t be removed');
    expect(error.fields).toEqual({ stops: 'Trichy has bookings on 3 trips, so it can’t be removed' });
    expect(await savedStops(id)).toHaveLength(3);
  });

  it('refuses to move a booked stop or put a new one before it', async () => {
    const { owner, id } = await chennaiMadurai();
    const { busId, seatId } = await addBus('bus_101');
    await book(await addTrip(busId, id, FUTURE), seatId, 0, 1);
    const [chennai, trichy, madurai] = await asInput(id);

    const moved = await caught(
      saveRoute(id, { name: 'Chennai to Madurai', isActive: true, stops: [chennai, { ...madurai, minutesFromStart: 200 }, { ...trichy, minutesFromStart: 480 }] }, owner, db),
    );
    expect(moved.message).toBe('Trichy has bookings on 1 trip, so it can’t be moved');

    const squeezed = await caught(
      saveRoute(
        id,
        {
          name: 'Chennai to Madurai',
          isActive: true,
          stops: [chennai, { city: 'Villupuram', point: 'New Bus Stand', minutesFromStart: 150 }, trichy, madurai],
        },
        owner,
        db,
      ),
    );
    expect(squeezed.message).toBe('Add new stops after Trichy: earlier stops have bookings on 1 trip');
  });

  it('still lets a booked route be renamed, its points and times edited, and stops added or removed after the booked part', async () => {
    const { owner, id } = await chennaiMadurai();
    const { busId, seatId } = await addBus('bus_101');
    await book(await addTrip(busId, id, FUTURE), seatId, 0, 1);
    const [chennai, trichy, madurai] = await asInput(id);

    await saveRoute(
      id,
      {
        name: 'Chennai to Kanyakumari',
        isActive: true,
        stops: [
          { ...chennai, point: 'Kilambakkam (KCBT)' },
          { ...trichy, minutesFromStart: 310 },
          { city: 'Dindigul', point: 'Bus Stand', minutesFromStart: 400 },
          { ...madurai, minutesFromStart: 490 },
          { city: 'kanyakumari', point: 'Bus Stand', minutesFromStart: 780 },
        ],
      },
      owner,
      db,
    );
    expect(await savedStops(id)).toEqual([
      [0, 'Chennai', 'Kilambakkam (KCBT)', 0],
      [1, 'Trichy', 'Central Bus Stand', 310],
      [2, 'Dindigul', 'Bus Stand', 400],
      [3, 'Madurai', 'Mattuthavani', 490],
      [4, 'Kanyakumari', 'Bus Stand', 780],
    ]);

    // Madurai is after the booked part, so it can go too
    const now = await asInput(id);
    await saveRoute(id, { name: 'Chennai to Kanyakumari', isActive: true, stops: [now[0], now[1], now[4]] }, owner, db);
    expect((await savedStops(id)).map((s) => s[1])).toEqual(['Chennai', 'Trichy', 'Kanyakumari']);
  });

  it('refuses a stop id from another route and an unknown route', async () => {
    const { owner, id } = await chennaiMadurai();
    const other = await createRoute({ name: 'Other', stops: CHENNAI_MADURAI }, owner, db);
    const [foreign] = await asInput(other);
    const mine = await asInput(id);
    const error = await caught(saveRoute(id, { name: 'Chennai to Madurai', isActive: true, stops: [foreign, mine[1], mine[2]] }, owner, db));
    expect(error.fields.form).toBe('These stops have changed since the page opened. Reload it and try again.');
    await expect(saveRoute(9999, { name: 'X', isActive: true, stops: mine }, owner, db)).rejects.toThrow('No route with that id');
  });

  it('takes a route out of use and back', async () => {
    const { owner, id } = await chennaiMadurai();
    await saveRoute(id, { name: 'Chennai to Madurai', isActive: false, stops: await asInput(id) }, owner, db);
    expect((await getRoute(id, db))!.isActive).toBe(false);
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'update_route'));
    expect(parseActivityData(log.data)).toEqual({ name: 'Chennai to Madurai', changed: ['isActive'], isActive: false });
  });
});

describe('listRoutes and listCities', () => {
  it('lists each route with where it starts and ends, its stops, duration and the buses running it', async () => {
    const owner = await addAdmin();
    const madurai = await createRoute({ name: 'Chennai to Madurai', stops: CHENNAI_MADURAI }, owner, db);
    const salem = await createRoute(
      {
        name: 'Bengaluru to Salem',
        stops: [
          { city: 'Bengaluru', point: 'Majestic', minutesFromStart: 0 },
          { city: 'Salem', point: 'New Bus Stand', minutesFromStart: 210 },
        ],
      },
      owner,
      db,
    );
    await saveRoute(salem, { name: 'Bengaluru to Salem', isActive: false, stops: await asInput(salem) }, owner, db);
    const a = await addBus('bus_101');
    const b = await addBus('bus_102');
    const c = await addBus('bus_103');
    await addTrip(a.busId, madurai, FUTURE);
    await addTrip(a.busId, madurai, new Date(FUTURE.getTime() + 86_400_000));
    await addTrip(b.busId, madurai, FUTURE);
    await addTrip(c.busId, madurai, PAST); // already ran
    await addTrip(c.busId, madurai, new Date(FUTURE.getTime() + 3_600_000), 'cancelled');

    expect(await listRoutes(db)).toEqual([
      { id: salem, name: 'Bengaluru to Salem', fromCity: 'Bengaluru', toCity: 'Salem', stops: 2, durationMin: 210, buses: 0, isActive: false, cities: ['Bengaluru', 'Salem'] },
      { id: madurai, name: 'Chennai to Madurai', fromCity: 'Chennai', toCity: 'Madurai', stops: 3, durationMin: 480, buses: 2, isActive: true, cities: ['Chennai', 'Trichy', 'Madurai'] },
    ]);
  });

  it('gives each city once, title-cased, A to Z', async () => {
    const owner = await addAdmin();
    await createRoute({ name: 'Chennai to Madurai', stops: CHENNAI_MADURAI }, owner, db);
    const [r] = await db.insert(routes).values({ name: 'Old' });
    // typed before cities were tidied
    await db.insert(stops).values([
      { routeId: Number(r.insertId), seq: 0, city: 'chennai', point: 'Guindy', minutesFromStart: 0 },
      { routeId: Number(r.insertId), seq: 1, city: 'Salem ', point: 'Bus Stand', minutesFromStart: 300 },
    ]);
    expect(await listCities(db)).toEqual(['Chennai', 'Madurai', 'Salem', 'Trichy']);
  });
});

/* ---------- the way back, copies, and where a bus can go next ---------- */

const CHENNAI_TRICHY: StopInput[] = [
  { city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
  { city: 'Vellore', point: 'New Bus Stand', minutesFromStart: 150 },
  { city: 'Trichy', point: 'Chathiram', minutesFromStart: 400 },
];

const stopRows = async (routeId: number) =>
  (await db.select().from(stops).where(eq(stops.routeId, routeId)).orderBy(asc(stops.seq))).map((s) => [s.seq, s.city, s.point, s.minutesFromStart]);

describe('createReturnRoute', () => {
  it('reverses the stops, mirrors the minutes and names it the other way round, with no fares', async () => {
    const owner = await addAdmin();
    const there = await createRoute({ name: 'Chennai to Trichy', stops: CHENNAI_TRICHY }, owner, db);
    await db.insert(fares).values({ routeId: there, fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 60000 });

    const back = await createReturnRoute(there, owner, db);
    const route = await getRoute(back, db);
    expect(route?.name).toBe('Trichy to Chennai');
    expect(route?.isActive).toBe(true);
    expect(await stopRows(back)).toEqual([
      [0, 'Trichy', 'Chathiram', 0],
      [1, 'Vellore', 'New Bus Stand', 250],
      [2, 'Chennai', 'Koyambedu', 400],
    ]);
    expect(await db.select().from(fares).where(eq(fares.routeId, back))).toEqual([]);

    const [log] = await db.select().from(activityLog).where(eq(activityLog.entityId, back));
    expect(log.action).toBe('create_return_route');
    expect(parseActivityData(log.data)).toMatchObject({ name: 'Trichy to Chennai', fromName: 'Chennai to Trichy', stops: 3 });
    expect((await recentActivity(1, db))[0].text).toBe('added Trichy to Chennai, the way back of Chennai to Trichy');

    // the name can change afterwards like any route's
    await saveRoute(back, { name: 'Trichy to Chennai via Vellore', isActive: true, stops: (route?.stops ?? []).map((s) => ({ id: s.id, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart })) }, owner, db);
    expect((await getRoute(back, db))?.name).toBe('Trichy to Chennai via Vellore');
  });

  it('picks a free name when the way back already exists, and refuses an unknown route', async () => {
    const owner = await addAdmin();
    const there = await createRoute({ name: 'Chennai to Trichy', stops: CHENNAI_TRICHY }, owner, db);
    await createReturnRoute(there, owner, db);
    const again = await createReturnRoute(there, owner, db);
    expect((await getRoute(again, db))?.name).toBe('Trichy to Chennai (2)');
    await expect(createReturnRoute(9999, owner, db)).rejects.toThrow('No route with that id');
  });
});

describe('duplicateRoute', () => {
  it('keeps the stops in order, names it a copy and logs duplicate_route', async () => {
    const owner = await addAdmin();
    const there = await createRoute({ name: 'Chennai to Trichy', stops: CHENNAI_TRICHY }, owner, db);
    const copy = await duplicateRoute(there, owner, db);
    expect((await getRoute(copy, db))?.name).toBe('Chennai to Trichy (copy)');
    expect(await stopRows(copy)).toEqual(await stopRows(there));
    expect((await getRoute(await duplicateRoute(there, owner, db), db))?.name).toBe('Chennai to Trichy (copy 2)');

    // a name already at the 191-character limit is cut to make room for its ending
    const long = await createRoute({ name: 'L'.repeat(191), stops: CHENNAI_TRICHY }, owner, db);
    const longCopy = (await getRoute(await duplicateRoute(long, owner, db), db))?.name ?? '';
    expect(longCopy.length).toBeLessThanOrEqual(191);
    expect(longCopy.endsWith(' (copy)')).toBe(true);

    const [log] = await db.select().from(activityLog).where(eq(activityLog.entityId, copy));
    expect(log.action).toBe('duplicate_route');
    expect((await recentActivity(5, db)).map((e) => e.text)).toContain('copied Chennai to Trichy as Chennai to Trichy (copy)');
  });
});

describe('copyReversedFares', () => {
  it('copies each fare to the same pair the other way along, by mirrored stop numbers', async () => {
    const owner = await addAdmin();
    const there = await createRoute({ name: 'Chennai to Trichy', stops: CHENNAI_TRICHY }, owner, db);
    await db.insert(fares).values([
      { routeId: there, fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 30000 }, // Chennai to Vellore
      { routeId: there, fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 60000 }, // Chennai to Trichy
      { routeId: there, fromSeq: 1, toSeq: 2, seatClass: 'sleeper_lower', amountPaise: 45000 }, // Vellore to Trichy
    ]);
    const back = await createReturnRoute(there, owner, db);
    expect(await faresHelp(back, db)).toEqual({ fares: 0, reverse: { id: there, name: 'Chennai to Trichy', fares: 3 } });
    expect(await copyReversedFares(there, back, owner, db)).toBe(3);
    expect(await faresHelp(back, db)).toEqual({ fares: 3, reverse: null });
    const copied = (await db.select().from(fares).where(eq(fares.routeId, back))).map((f) => [f.fromSeq, f.toSeq, f.seatClass, f.amountPaise]);
    expect(copied.sort()).toEqual(
      [
        [1, 2, 'seater', 30000], // Vellore to Chennai
        [0, 2, 'seater', 60000], // Trichy to Chennai
        [0, 1, 'sleeper_lower', 45000], // Trichy to Vellore
      ].sort(),
    );
    expect((await recentActivity(1, db))[0].text).toBe('gave Trichy to Chennai the fares of Chennai to Trichy, the other way round');
    // once it has fares, it is changed on the Fares page instead
    await expect(copyReversedFares(there, back, owner, db)).rejects.toThrow('Trichy to Chennai already has fares');
  });

  it('refuses when the stops no longer mirror each other', async () => {
    const owner = await addAdmin();
    const there = await createRoute({ name: 'Chennai to Trichy', stops: CHENNAI_TRICHY }, owner, db);
    const other = await createRoute({ name: 'Trichy to Salem', stops: [{ city: 'Trichy', point: 'A', minutesFromStart: 0 }, { city: 'Salem', point: 'B', minutesFromStart: 120 }] }, owner, db);
    await expect(copyReversedFares(there, other, owner, db)).rejects.toThrow('The stops of Trichy to Salem are not those of Chennai to Trichy the other way round');
  });
});

describe('routesStartingAt', () => {
  it('lists the routes in use that start at a city, whatever its case', async () => {
    const owner = await addAdmin();
    const there = await createRoute({ name: 'Chennai to Trichy', stops: CHENNAI_TRICHY }, owner, db);
    const back = await createReturnRoute(there, owner, db);
    const off = await createRoute({ name: 'Chennai to Salem', stops: [{ city: 'Chennai', point: 'Guindy', minutesFromStart: 0 }, { city: 'Salem', point: 'B', minutesFromStart: 300 }] }, owner, db);
    await saveRoute(off, { name: 'Chennai to Salem', isActive: false, stops: ((await getRoute(off, db))?.stops ?? []).map((s) => ({ id: s.id, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart })) }, owner, db);

    expect((await routesStartingAt('  chennai ', db)).map((r) => r.id)).toEqual([there]);
    expect((await routesStartingAt('TRICHY', db)).map((r) => [r.id, r.fromCity, r.toCity, r.durationMin])).toEqual([[back, 'Trichy', 'Chennai', 400]]);
    expect(await routesStartingAt('Madurai', db)).toEqual([]);
  });
});
