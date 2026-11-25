import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, enquiries, enquiryEvents, fares, routes, seatLegs, seats, stops, surcharges, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { parseActivityData } from '@/lib/server/activity';
import {
  cancelMyEnquiry,
  createEnquiry,
  EnquiryError,
  getMyEnquiry,
  listMyEnquiries,
  type EnquiryInput,
} from '@/lib/server/enquiries';
import { updateBus } from '@/lib/server/buses';
import { cancelTrip } from '@/lib/server/trips';
import { saveSettings } from '@/lib/server/settings';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

// the actions ask who is signed in: stand in for the session
const guard = vi.hoisted(() => ({ currentUser: vi.fn() }));
vi.mock('@/lib/server/guard', () => guard);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  guard.currentUser.mockReset();
});

afterAll(async () => {
  await closeTestDb();
});

const NOW = new Date('2026-11-24T06:30:00Z'); // noon in India, Tue 24 Nov
const MIN = 60_000;
/** 21:30 in India on Wed 25 Nov. */
const NIGHT_BUS = new Date('2026-11-25T16:00:00Z');

async function addBus(code = 'bus_101', opts: { isActive?: boolean } = {}) {
  const [res] = await db.insert(buses).values({
    code,
    name: `Night Rider ${code}`,
    amenities: [],
    isAc: true,
    isActive: opts.isActive ?? true,
    busType: 'seater_sleeper',
    seatPattern: '2+1',
  });
  const busId = Number(res.insertId);
  await db.insert(seats).values([
    { busId, label: 'L1', kind: 'sleeper', deck: 'lower', row: 0, col: 0 },
    { busId, label: 'U1', kind: 'sleeper', deck: 'upper', row: 0, col: 0 },
    { busId, label: 'S1', kind: 'seater', deck: 'lower', row: 2, col: 2 },
    { busId, label: 'S2', kind: 'seater', deck: 'lower', row: 2, col: 3 },
    { busId, label: 'S3', kind: 'seater', deck: 'lower', row: 3, col: 2 },
    { busId, label: 'S4', kind: 'seater', deck: 'lower', row: 3, col: 3, isQuota: true },
    { busId, label: 'S5', kind: 'seater', deck: 'lower', row: 4, col: 2 },
    { busId, label: 'S6', kind: 'seater', deck: 'lower', row: 4, col: 3 },
    { busId, label: 'S7', kind: 'seater', deck: 'lower', row: 5, col: 2 },
  ]);
  return busId;
}

async function seatIdOf(busId: number, label: string) {
  const all = await db.select({ id: seats.id, busId: seats.busId, label: seats.label }).from(seats);
  return all.find((s) => s.busId === busId && s.label === label)!.id;
}

/** Chennai 0, Trichy 5 h 30, Madurai 8 h; seater ₹500, berths ₹800 / ₹700 for the whole way. */
async function addRoute() {
  const [res] = await db.insert(routes).values({ name: 'Chennai to Madurai' });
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

async function addUser(name: string, role: 'customer' | 'admin' | 'agent' = 'customer', status: 'active' | 'disabled' = 'active') {
  const [res] = await db.insert(users).values({ role, name, status, phone: null, email: null });
  return Number(res.insertId);
}

async function world() {
  const busId = await addBus();
  const routeId = await addRoute();
  const tripId = await addTrip(busId, routeId);
  const meena = await addUser('Meena R');
  const ravi = await addUser('Ravi K');
  return { busId, routeId, tripId, meena, ravi };
}

const passenger = (name = 'Meena R', age: number | string = 34, gender = 'female') => ({ name, age, gender });

function input(tripId: number, over: Partial<EnquiryInput> = {}): EnquiryInput {
  return {
    tripId,
    fromSeq: 0,
    toSeq: 2,
    seats: ['L1', 'S1'],
    passengers: [passenger(), passenger('Arun R', 36, 'male')],
    phone: '+91 98400 12345',
    email: '  Meena@Example.com ',
    ...over,
  } as EnquiryInput;
}

/** What createEnquiry refused with: its field errors. */
async function refusal(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p;
  } catch (error) {
    if (error instanceof EnquiryError) return error.fields;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('createEnquiry', () => {
  it('keeps the enquiry with server prices, counts, a normalised phone and email, a sent event and a log line', async () => {
    const { tripId, meena } = await world();
    const { id } = await createEnquiry(input(tripId), meena, NOW, db);

    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id));
    expect(row.customerId).toBe(meena);
    expect(row.tripId).toBe(tripId);
    expect([row.fromSeq, row.toSeq]).toEqual([0, 2]);
    expect(row.status).toBe('sent');
    expect(row.contactPhone).toBe('9840012345');
    expect(row.email).toBe('meena@example.com');
    expect(row.seaterCount).toBe(1);
    expect(row.sleeperCount).toBe(1);
    expect(row.totalPaise).toBe(130_000);
    expect(row.claimedBy).toBeNull();
    const seatsKept = typeof row.seats === 'string' ? JSON.parse(row.seats) : row.seats;
    expect(seatsKept).toEqual([
      { label: 'L1', seatClass: 'sleeper_lower', farePaise: 80_000, partly: false, fareProvisional: false },
      { label: 'S1', seatClass: 'seater', farePaise: 50_000, partly: false, fareProvisional: false },
    ]);
    expect(row.surchargeRuleId).toBeNull();
    const people = typeof row.passengers === 'string' ? JSON.parse(row.passengers) : row.passengers;
    expect(people).toEqual([
      { name: 'Meena R', age: 34, gender: 'female' },
      { name: 'Arun R', age: 36, gender: 'male' },
    ]);

    const events = await db.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, id));
    expect(events.map((e) => [e.kind, e.byUser])).toEqual([['sent', meena]]);

    const log = await db.select().from(activityLog).where(eq(activityLog.entity, 'enquiry'));
    expect(log).toHaveLength(1);
    expect(log[0].userId).toBe(meena);
    expect(log[0].action).toBe('send_enquiry');
    expect(log[0].entityId).toBe(id);
    expect(parseActivityData(log[0].data)).toMatchObject({ tripId, seats: ['L1', 'S1'], seatCount: 2, busCode: 'bus_101' });
  });

  it('never holds a seat: the seat map still shows the asked seats free', async () => {
    const { tripId, meena } = await world();
    await createEnquiry(input(tripId), meena, NOW, db);
    expect(await db.select().from(seatLegs)).toHaveLength(0);
  });

  it('works the price out on the server, surcharge of the boarding date included, whatever the client says', async () => {
    const { tripId, meena, routeId } = await world();
    const [rule] = await db.insert(surcharges).values({ name: 'Festival', percent: 20, dateFrom: '2026-11-25', dateTo: '2026-11-25', routeId });
    const sneaky = { ...input(tripId, { seats: ['S1'], passengers: [passenger()] }), totalPaise: 100, farePaise: 1 } as EnquiryInput;
    const { id } = await createEnquiry(sneaky, meena, NOW, db);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id));
    expect(row.totalPaise).toBe(60_000);
    expect(row.surchargePercent).toBe(20);
    expect(row.surchargeRuleId).toBe(Number(rule.insertId));
    expect(row.surchargeName).toBe('Festival');
  });

  it('takes a partly free seat as a conductor-decides request, priced for the whole part', async () => {
    const { tripId, meena, busId } = await world();
    // S2 is booked Chennai to Trichy: free from Trichy for Chennai to Madurai
    await db.insert(seatLegs).values({ tripId, seatId: await seatIdOf(busId, 'S2'), fromSeq: 0, toSeq: 1, kind: 'booked' });
    const { id } = await createEnquiry(input(tripId, { seats: ['S2'], passengers: [passenger()] }), meena, NOW, db);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id));
    const kept = typeof row.seats === 'string' ? JSON.parse(row.seats) : row.seats;
    expect(kept).toEqual([{ label: 'S2', seatClass: 'seater', farePaise: 50_000, partly: true, freeFrom: 1, freeTo: 2, fareProvisional: true }]);
  });

  it('refuses seats that are booked, held or asked for (a request) for that part, and quota seats always', async () => {
    const { tripId, meena, busId } = await world();
    await db.insert(seatLegs).values([
      { tripId, seatId: await seatIdOf(busId, 'S1'), fromSeq: 0, toSeq: 2, kind: 'booked' },
      { tripId, seatId: await seatIdOf(busId, 'S2'), fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: new Date(NOW.getTime() + 10 * MIN) },
      { tripId, seatId: await seatIdOf(busId, 'S3'), fromSeq: 0, toSeq: 2, kind: 'request', expiresAt: new Date(NOW.getTime() + 10 * MIN) },
    ]);
    const one = (label: string) => input(tripId, { seats: [label], passengers: [passenger()] });
    expect((await refusal(createEnquiry(one('S1'), meena, NOW, db))).seats).toMatch(/S1 is booked/);
    expect((await refusal(createEnquiry(one('S2'), meena, NOW, db))).seats).toMatch(/S2 is on hold/);
    expect((await refusal(createEnquiry(one('S3'), meena, NOW, db))).seats).toMatch(/S3 is on hold/);
    expect((await refusal(createEnquiry(one('S4'), meena, NOW, db))).seats).toMatch(/S4 is kept for passengers who board on the way/);
    expect((await refusal(createEnquiry(one('Z9'), meena, NOW, db))).seats).toMatch(/Z9 is not a seat on this bus/);
    // an expired hold no longer counts
    await db.update(seatLegs).set({ expiresAt: new Date(NOW.getTime() - MIN) }).where(eq(seatLegs.kind, 'hold'));
    await expect(createEnquiry(one('S2'), meena, NOW, db)).resolves.toMatchObject({ id: expect.any(Number) });
    expect(await db.select().from(enquiries)).toHaveLength(1);
  });

  it('refuses a cancelled, departed or gone trip, a bus out of service, and stops in the wrong order', async () => {
    const { tripId, meena, busId, routeId } = await world();
    const cancelled = await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + 86_400_000), 'cancelled');
    const departed = await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + 2 * 86_400_000), 'departed');
    const gone = await addTrip(busId, routeId, new Date(NOW.getTime() - 60 * MIN));
    expect((await refusal(createEnquiry(input(cancelled), meena, NOW, db))).form).toMatch(/cancelled/);
    expect((await refusal(createEnquiry(input(departed), meena, NOW, db))).form).toMatch(/already left/);
    expect((await refusal(createEnquiry(input(gone), meena, NOW, db))).form).toMatch(/already left Chennai/);
    expect((await refusal(createEnquiry(input(tripId, { fromSeq: 2, toSeq: 0 }), meena, NOW, db))).form).toMatch(/before your drop point/);
    expect((await refusal(createEnquiry(input(999_999), meena, NOW, db))).form).toMatch(/could not find this bus/);
    await db.update(buses).set({ isActive: false }).where(eq(buses.id, busId));
    expect((await refusal(createEnquiry(input(tripId), meena, NOW, db))).form).toMatch(/not running/);
    expect(await db.select().from(enquiries)).toHaveLength(0);
  });

  it('checks the seats: at least one, at most six, each once', async () => {
    const { tripId, meena } = await world();
    const six = ['L1', 'U1', 'S1', 'S2', 'S3', 'S5'];
    const people = (n: number) => Array.from({ length: n }, (_, i) => passenger(`Person ${i + 1}`));
    expect((await refusal(createEnquiry(input(tripId, { seats: [], passengers: [] }), meena, NOW, db))).seats).toMatch(/Pick at least one seat/);
    expect((await refusal(createEnquiry(input(tripId, { seats: [...six, 'S6'], passengers: people(7) }), meena, NOW, db))).seats).toMatch(/at most 6/);
    expect((await refusal(createEnquiry(input(tripId, { seats: ['S1', 's1'], passengers: people(2) }), meena, NOW, db))).seats).toMatch(/S1 is in the list twice/);
    expect((await refusal(createEnquiry(input(tripId, { seats: 'S1' as unknown as string[] }), meena, NOW, db))).seats).toMatch(/Pick at least one seat/);
    await expect(createEnquiry(input(tripId, { seats: six, passengers: people(6) }), meena, NOW, db)).resolves.toBeTruthy();
  });

  it('checks the passengers: one per seat, each with a name, an age of 1 to 120 and a gender', async () => {
    const { tripId, meena } = await world();
    const send = (passengers: unknown[]) => refusal(createEnquiry(input(tripId, { passengers } as Partial<EnquiryInput>), meena, NOW, db));
    expect((await send([passenger()])).passengers).toMatch(/one passenger for each seat/i);
    expect((await send([passenger(), passenger(), passenger()])).passengers).toMatch(/one passenger for each seat/i);
    const bad = await send([passenger('  '), passenger('Arun', 0, 'x')]);
    expect(bad['passenger.0.name']).toMatch(/name/i);
    expect(bad['passenger.1.age']).toMatch(/1 to 120/);
    expect(bad['passenger.1.gender']).toMatch(/Choose/);
    expect((await send([passenger('Meena', 121), passenger('Arun', 12.5)]))['passenger.0.age']).toMatch(/1 to 120/);
    expect((await send([passenger('Meena', 121), passenger('Arun', 12.5)]))['passenger.1.age']).toMatch(/1 to 120/);
    expect((await send([passenger('x'.repeat(81)), passenger()]))['passenger.0.name']).toMatch(/80/);
    expect((await send('nope' as unknown as unknown[])).passengers).toMatch(/one passenger for each seat/i);
    // a typed age arrives as text: fine
    await expect(createEnquiry(input(tripId, { passengers: [passenger('Meena', '34'), passenger('Arun', ' 7 ')] } as Partial<EnquiryInput>), meena, NOW, db)).resolves.toBeTruthy();
  });

  it('needs a phone it can reach (normalised) and takes an email only if it looks like one', async () => {
    const { tripId, meena } = await world();
    expect((await refusal(createEnquiry(input(tripId, { phone: '12345' }), meena, NOW, db))).phone).toMatch(/10-digit/);
    expect((await refusal(createEnquiry(input(tripId, { phone: '' }), meena, NOW, db))).phone).toMatch(/10-digit/);
    expect((await refusal(createEnquiry(input(tripId, { email: 'meena@' }), meena, NOW, db))).email).toMatch(/email address/);
    const { id } = await createEnquiry(input(tripId, { phone: '098400 12345', email: '' }), meena, NOW, db);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id));
    expect(row.contactPhone).toBe('9840012345');
    expect(row.email).toBeNull();
  });

  it('is for active customers only: nobody, staff, agents and disabled accounts are refused', async () => {
    const { tripId } = await world();
    const admin = await addUser('Dev Admin', 'admin');
    const agent = await addUser('Agent A', 'agent');
    const gone = await addUser('Old Customer', 'customer', 'disabled');
    for (const who of [0, 999_999, admin, agent, gone]) {
      expect((await refusal(createEnquiry(input(tripId), who, NOW, db))).form).toMatch(/Log in with a customer account/);
    }
    expect(await db.select().from(enquiries)).toHaveLength(0);
  });

  it('refuses the same seats on the same trip from the same customer within a minute, even at the same moment', async () => {
    const { tripId, meena, ravi } = await world();
    await createEnquiry(input(tripId), meena, NOW, db);
    // same seats in another order, 59 s later
    const again = await refusal(createEnquiry(input(tripId, { seats: ['S1', 'L1'] }), meena, new Date(NOW.getTime() + 59_000), db));
    expect(again.form).toMatch(/You sent this enquiry a moment ago/);
    // other seats, the same seats for another part of the route, or another customer: fine
    const others = await createEnquiry(input(tripId, { seats: ['S2', 'S3'] }), meena, new Date(NOW.getTime() + 5_000), db);
    const part = await createEnquiry(input(tripId, { fromSeq: 1 }), meena, new Date(NOW.getTime() + 6_000), db);
    await expect(createEnquiry(input(tripId), ravi, new Date(NOW.getTime() + 5_000), db)).resolves.toBeTruthy();
    // (cancelled again, to stay under the limit of open enquiries for one trip)
    await cancelMyEnquiry(others.id, meena, db, new Date(NOW.getTime() + 7_000));
    await cancelMyEnquiry(part.id, meena, db, new Date(NOW.getTime() + 8_000));
    // after a minute: fine
    await expect(createEnquiry(input(tripId), meena, new Date(NOW.getTime() + 61_000), db)).resolves.toBeTruthy();

    // two at once: the customer's row is locked, so exactly one gets through
    const t = new Date(NOW.getTime() + 10 * MIN);
    const both = await Promise.allSettled([
      createEnquiry(input(tripId, { seats: ['S5'], passengers: [passenger()] }), meena, t, db),
      createEnquiry(input(tripId, { seats: ['S5'], passengers: [passenger()] }), meena, t, db),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = both.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(EnquiryError);
  });

  it('never locks two different customers against each other: both send at the same moment', async () => {
    const { tripId, meena, ravi } = await world();
    const asha = await addUser('Asha V');
    const vel = await addUser('Vel M');
    const t = new Date(NOW.getTime() + 20 * MIN);
    // a few rounds: a deadlock between them would fail one of each pair
    for (const [i, seat] of ['S1', 'S2', 'S3'].entries()) {
      const at = new Date(t.getTime() + i * 2 * MIN);
      const all = await Promise.allSettled(
        [meena, ravi, asha, vel].map((who) => createEnquiry(input(tripId, { seats: [seat], passengers: [passenger()] }), who, at, db)),
      );
      expect(all.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled']);
    }
    expect(await db.select().from(enquiries)).toHaveLength(12);
  });

  it('lets a cancelled enquiry be sent again at once', async () => {
    const { tripId, meena } = await world();
    const { id } = await createEnquiry(input(tripId), meena, NOW, db);
    await cancelMyEnquiry(id, meena, db, new Date(NOW.getTime() + 10_000));
    await expect(createEnquiry(input(tripId), meena, new Date(NOW.getTime() + 20_000), db)).resolves.toBeTruthy();
  });
});

/** An enquiry written straight to the table: for the limits, which count rows, not how they came. */
async function seedEnquiry(customerId: number, tripId: number, status: 'sent' | 'claimed' | 'cancelled' | 'expired' | 'ticketed', createdAt: Date, label = 'S7') {
  const [res] = await db.insert(enquiries).values({
    customerId,
    tripId,
    fromSeq: 0,
    toSeq: 2,
    seats: [{ label, seatClass: 'seater', farePaise: 50_000, partly: false, fareProvisional: false }],
    passengers: [{ name: 'Meena R', age: 34, gender: 'female' }],
    contactPhone: '9840012345',
    totalPaise: 50_000,
    status,
    createdAt,
  });
  return Number(res.insertId);
}

/** The refusal itself, for its flags. */
async function refused(p: Promise<unknown>): Promise<EnquiryError> {
  try {
    await p;
  } catch (error) {
    if (error instanceof EnquiryError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('the limits on enquiries', () => {
  const one = (tripId: number, label: string) => input(tripId, { seats: [label], passengers: [passenger()] });

  it('takes at most 3 open enquiries from one customer for one trip', async () => {
    const { tripId, meena, ravi } = await world();
    const ids: number[] = [];
    for (const [i, label] of ['S1', 'S2', 'S3'].entries()) ids.push((await createEnquiry(one(tripId, label), meena, new Date(NOW.getTime() + i * MIN), db)).id);
    const no = await refused(createEnquiry(one(tripId, 'S5'), meena, new Date(NOW.getTime() + 5 * MIN), db));
    expect(no.fields.form).toMatch(/already have 3 open enquiries for this bus/);
    expect(no.myTrips).toBe(true);
    // another customer is not counted against her
    await expect(createEnquiry(one(tripId, 'S5'), ravi, new Date(NOW.getTime() + 5 * MIN), db)).resolves.toBeTruthy();
    // a closed one no longer counts
    await cancelMyEnquiry(ids[0], meena, db, new Date(NOW.getTime() + 6 * MIN));
    await expect(createEnquiry(one(tripId, 'S6'), meena, new Date(NOW.getTime() + 7 * MIN), db)).resolves.toBeTruthy();
  });

  it('takes at most 10 open enquiries for trips still to come', async () => {
    const { busId, routeId, meena } = await world();
    const day = 86_400_000;
    const tripIds: number[] = [];
    for (let i = 0; i < 11; i++) tripIds.push(await addTrip(busId, routeId, new Date(NIGHT_BUS.getTime() + (i + 1) * day)));
    const firstTen: number[] = [];
    for (let i = 0; i < 10; i++) firstTen.push((await createEnquiry(one(tripIds[i], 'S1'), meena, new Date(NOW.getTime() + i * MIN), db)).id);
    const no = await refused(createEnquiry(one(tripIds[10], 'S1'), meena, new Date(NOW.getTime() + 20 * MIN), db));
    expect(no.fields.form).toMatch(/10 open enquiries for trips still to come/);
    expect(no.myTrips).toBe(true);
    // a closed one no longer counts
    await db.update(enquiries).set({ status: 'expired' }).where(eq(enquiries.id, firstTen[0]));
    await expect(createEnquiry(one(tripIds[10], 'S1'), meena, new Date(NOW.getTime() + 21 * MIN), db)).resolves.toBeTruthy();
    // nor one whose bus has already left her stop
    const gone = await addTrip(busId, routeId, new Date(NOW.getTime() - 60 * MIN));
    await seedEnquiry(meena, gone, 'sent', new Date(NOW.getTime() - 2 * day));
    expect((await refused(createEnquiry(one(tripIds[10], 'S2'), meena, new Date(NOW.getTime() + 22 * MIN), db))).fields.form).toMatch(/10 open/);
    await db.update(enquiries).set({ status: 'cancelled' }).where(eq(enquiries.id, firstTen[1]));
    await expect(createEnquiry(one(tripIds[10], 'S2'), meena, new Date(NOW.getTime() + 23 * MIN), db)).resolves.toBeTruthy();
  });

  it('takes at most 20 enquiries in 24 hours, cancelled ones included', async () => {
    const { tripId, meena } = await world();
    for (let i = 0; i < 20; i++) await seedEnquiry(meena, tripId, 'cancelled', new Date(NOW.getTime() - (23 * 60 - i) * MIN));
    const no = await refused(createEnquiry(one(tripId, 'S1'), meena, NOW, db));
    expect(no.fields.form).toMatch(/20 enquiries in the last 24 hours/);
    expect(no.myTrips).toBe(true);
    // the oldest falls out of the 24 hours: one more may go
    await expect(createEnquiry(one(tripId, 'S1'), meena, new Date(NOW.getTime() + 61 * MIN), db)).resolves.toBeTruthy();
    expect(await db.select().from(enquiries)).toHaveLength(21);
  });
});

describe('Bus Radio closing enquiries', () => {
  const MS_DAY = 86_400_000;
  /** Comfortably ahead of the real clock: cancelTrip and updateBus look at the time now. */
  const AHEAD = new Date(Math.ceil((Date.now() + 3 * MS_DAY) / MIN) * MIN);
  const statusOf = async (id: number) => (await db.select({ s: enquiries.status }).from(enquiries).where(eq(enquiries.id, id)))[0].s;

  it('closes the open enquiries of a cancelled trip, with an event and the count in the log', async () => {
    const { busId, routeId, meena, ravi } = await world();
    const admin = await addUser('Dev Admin', 'admin');
    const tripId = await addTrip(busId, routeId, AHEAD);
    const other = await addTrip(busId, routeId, new Date(AHEAD.getTime() + MS_DAY));
    const sent = (await createEnquiry(input(tripId, { seats: ['S1'], passengers: [passenger()] }), meena, NOW, db)).id;
    const claimed = (await createEnquiry(input(tripId, { seats: ['S2'], passengers: [passenger()] }), ravi, NOW, db)).id;
    await db.update(enquiries).set({ status: 'claimed' }).where(eq(enquiries.id, claimed));
    const held = (await createEnquiry(input(tripId, { seats: ['S3'], passengers: [passenger()] }), meena, new Date(NOW.getTime() + MIN), db)).id;
    await db.update(enquiries).set({ status: 'seats_held' }).where(eq(enquiries.id, held));
    const mine = (await createEnquiry(input(tripId, { seats: ['S5'], passengers: [passenger()] }), ravi, new Date(NOW.getTime() + MIN), db)).id;
    await cancelMyEnquiry(mine, ravi, db, new Date(NOW.getTime() + 2 * MIN));
    const elsewhere = (await createEnquiry(input(other, { seats: ['S1'], passengers: [passenger()] }), meena, new Date(NOW.getTime() + 2 * MIN), db)).id;

    await cancelTrip(tripId, admin, db);

    for (const id of [sent, claimed, held]) {
      expect(await statusOf(id)).toBe('cancelled');
      const ev = await db.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, id));
      expect(ev.at(-1)).toMatchObject({ kind: 'cancelled', text: 'Trip cancelled by Bus Radio', byUser: admin });
    }
    // the customer's own cancel stays theirs; another trip is untouched
    expect((await db.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, mine))).map((e) => e.byUser)).toEqual([ravi, ravi]);
    expect(await statusOf(elsewhere)).toBe('sent');

    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'cancel_trip'));
    expect(parseActivityData(log.data)).toMatchObject({ closedEnquiries: 3 });

    // My trips knows the trip is cancelled
    const cards = await listMyEnquiries(meena, db);
    expect(cards.find((c) => c.id === sent)).toMatchObject({ status: 'cancelled', tripStatus: 'cancelled' });
    expect(cards.find((c) => c.id === elsewhere)).toMatchObject({ status: 'sent', tripStatus: 'scheduled' });
  });

  it('closes the open enquiries on a bus’s trips still to come when it goes out of service', async () => {
    const { busId, routeId, meena, ravi } = await world();
    const admin = await addUser('Dev Admin', 'admin');
    const ahead = await addTrip(busId, routeId, AHEAD);
    const later = await addTrip(busId, routeId, new Date(AHEAD.getTime() + MS_DAY));
    const left = await addTrip(busId, routeId, new Date(Math.floor((Date.now() - 2 * 3_600_000) / MIN) * MIN));
    const otherBus = await addBus('bus_202');
    const otherTrip = await addTrip(otherBus, routeId, AHEAD);

    const a = (await createEnquiry(input(ahead, { seats: ['S1'], passengers: [passenger()] }), meena, NOW, db)).id;
    const b = (await createEnquiry(input(later, { seats: ['S2'], passengers: [passenger()] }), ravi, NOW, db)).id;
    await db.update(enquiries).set({ status: 'payment_check' }).where(eq(enquiries.id, b));
    const c = await seedEnquiry(meena, left, 'sent', new Date(Date.now() - 3 * 3_600_000));
    const d = (await createEnquiry(input(otherTrip, { seats: ['S1'], passengers: [passenger()] }), ravi, NOW, db)).id;

    const details = { name: 'Night Rider', isAc: true, amenities: [] as string[] };
    // still in service: nothing closes
    await updateBus(busId, { ...details, isActive: true }, admin, db);
    expect(await db.select().from(enquiries).where(eq(enquiries.status, 'cancelled'))).toHaveLength(0);

    await updateBus(busId, { ...details, isActive: false }, admin, db);
    expect(await statusOf(a)).toBe('cancelled');
    expect(await statusOf(b)).toBe('cancelled');
    expect(await statusOf(c)).toBe('sent'); // that bus has already left
    expect(await statusOf(d)).toBe('sent'); // another bus
    const ev = await db.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, b));
    expect(ev.at(-1)).toMatchObject({ kind: 'cancelled', text: 'This bus is no longer running', byUser: admin });
    const logs = await db.select().from(activityLog).where(eq(activityLog.action, 'update_bus'));
    expect(parseActivityData(logs.at(-1)!.data)).toMatchObject({ isActive: false, closedEnquiries: 2 });

    // saved again while out of service: nothing more happens
    await updateBus(busId, { ...details, isActive: false }, admin, db);
    expect(await db.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, b))).toHaveLength(2);
  });
});

describe('listMyEnquiries and getMyEnquiry', () => {
  it('lists only the customer’s own enquiries, newest first, with the trip in words', async () => {
    const { tripId, meena, ravi } = await world();
    const first = await createEnquiry(input(tripId), meena, NOW, db);
    const second = await createEnquiry(input(tripId, { seats: ['U1'], passengers: [passenger()], fromSeq: 1 }), meena, new Date(NOW.getTime() + 5 * MIN), db);
    await createEnquiry(input(tripId), ravi, NOW, db);

    const mine = await listMyEnquiries(meena, db);
    expect(mine.map((e) => e.id)).toEqual([second.id, first.id]);
    expect(mine[0]).toMatchObject({
      status: 'sent',
      seats: ['U1'],
      passengerCount: 1,
      totalPaise: 22_000, // U1 Trichy to Madurai: the whole-way ₹700 shared out by minutes, as the map prices it
      fromCity: 'Trichy',
      fromPoint: 'Central bus stand',
      toCity: 'Madurai',
      toPoint: 'Mattuthavani',
      busName: 'Night Rider bus_101',
    });
    expect(mine[0].boardAt.toISOString()).toBe(new Date(NIGHT_BUS.getTime() + 330 * MIN).toISOString());
    expect(mine[0].dropAt.toISOString()).toBe(new Date(NIGHT_BUS.getTime() + 480 * MIN).toISOString());
    expect(await listMyEnquiries(ravi, db)).toHaveLength(1);
    expect(await listMyEnquiries(999_999, db)).toEqual([]);
  });

  it('gives a customer their own enquiry with its events, and nothing for anyone else’s', async () => {
    const { tripId, meena, ravi } = await world();
    const { id } = await createEnquiry(input(tripId), meena, NOW, db);
    const mine = await getMyEnquiry(id, meena, db);
    expect(mine).toMatchObject({
      id,
      tripId,
      status: 'sent',
      contactPhone: '9840012345',
      email: 'meena@example.com',
      totalPaise: 130_000,
      passengers: [
        { name: 'Meena R', age: 34, gender: 'female' },
        { name: 'Arun R', age: 36, gender: 'male' },
      ],
      seatList: [
        { label: 'L1', seatClass: 'sleeper_lower', farePaise: 80_000, partly: false, fareProvisional: false },
        { label: 'S1', seatClass: 'seater', farePaise: 50_000, partly: false, fareProvisional: false },
      ],
    });
    expect(mine!.events.map((e) => e.kind)).toEqual(['sent']);
    expect(await getMyEnquiry(id, ravi, db)).toBeNull();
    expect(await getMyEnquiry(Number.NaN, meena, db)).toBeNull();
    expect(await getMyEnquiry(999_999, meena, db)).toBeNull();
  });
});

describe('cancelMyEnquiry', () => {
  it('cancels the customer’s own enquiry before it is ticketed, with an event and a log line', async () => {
    const { tripId, meena } = await world();
    const { id } = await createEnquiry(input(tripId), meena, NOW, db);
    await cancelMyEnquiry(id, meena, db, new Date(NOW.getTime() + MIN));
    const after = await getMyEnquiry(id, meena, db);
    expect(after!.status).toBe('cancelled');
    expect(after!.events.map((e) => [e.kind, e.byUser])).toEqual([
      ['sent', meena],
      ['cancelled', meena],
    ]);
    const log = await db.select().from(activityLog).where(eq(activityLog.action, 'cancel_enquiry'));
    expect(log.map((l) => [l.userId, l.entity, l.entityId])).toEqual([[meena, 'enquiry', id]]);
    expect(parseActivityData(log[0].data)).toMatchObject({ seatCount: 2, busCode: 'bus_101' });
    // twice: refused, nothing more written
    expect((await refusal(cancelMyEnquiry(id, meena, db, NOW))).form).toMatch(/already cancelled/);
    expect(await db.select().from(enquiryEvents)).toHaveLength(2);
  });

  it('works at every stage before the ticket, never after', async () => {
    const { tripId, meena } = await world();
    for (const status of ['claimed', 'seats_held', 'payment_check'] as const) {
      const { id } = await createEnquiry(input(tripId, { seats: ['S7'], passengers: [passenger()] }), meena, NOW, db);
      await db.update(enquiries).set({ status }).where(eq(enquiries.id, id));
      await cancelMyEnquiry(id, meena, db, NOW);
      expect((await getMyEnquiry(id, meena, db))!.status).toBe('cancelled');
      await db.delete(enquiryEvents);
      await db.delete(activityLog);
      await db.delete(enquiries);
    }
    const { id } = await createEnquiry(input(tripId), meena, NOW, db);
    await db.update(enquiries).set({ status: 'ticketed' }).where(eq(enquiries.id, id));
    expect((await refusal(cancelMyEnquiry(id, meena, db, NOW))).form).toMatch(/ticket is issued/);
    await db.update(enquiries).set({ status: 'expired' }).where(eq(enquiries.id, id));
    expect((await refusal(cancelMyEnquiry(id, meena, db, NOW))).form).toMatch(/closed/);
  });

  it('refuses someone else’s enquiry as if it were not there, and an enquiry whose bus has left', async () => {
    const { tripId, meena, ravi } = await world();
    const { id } = await createEnquiry(input(tripId), meena, NOW, db);
    expect((await refusal(cancelMyEnquiry(id, ravi, db, NOW))).form).toMatch(/could not find/);
    expect((await refusal(cancelMyEnquiry(999_999, meena, db, NOW))).form).toMatch(/could not find/);
    expect((await getMyEnquiry(id, meena, db))!.status).toBe('sent');
    expect((await refusal(cancelMyEnquiry(id, meena, db, new Date(NIGHT_BUS.getTime() + MIN)))).form).toMatch(/already left/);
  });
});

describe('the enquiry actions', () => {
  it('refuses to send signed out, saying to log in, and writes nothing', async () => {
    const { tripId } = await world();
    guard.currentUser.mockResolvedValue(null);
    const { sendEnquiryAction } = await import('@/lib/server/enquiry-actions');
    const r = await sendEnquiryAction(input(tripId));
    expect(r).toMatchObject({ ok: false, signIn: true });
    expect(await db.select().from(enquiries)).toHaveLength(0);
  });

  it('refuses a signed-in staff member, and cancels only for a customer', async () => {
    const { tripId, meena } = await world();
    guard.currentUser.mockResolvedValue({ id: 1, role: 'admin', name: 'Dev Admin', busId: null });
    const { sendEnquiryAction, cancelEnquiryAction } = await import('@/lib/server/enquiry-actions');
    const r = await sendEnquiryAction(input(tripId));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.form).toMatch(/customer account/);

    guard.currentUser.mockResolvedValue(null);
    expect(await cancelEnquiryAction(1)).toMatchObject({ ok: false, signIn: true });
    void meena;
  });

  it('says staff and agents are on the wrong kind of account', async () => {
    const { tripId } = await world();
    guard.currentUser.mockResolvedValue({ id: 1, role: 'agent', name: 'Agent A', busId: null });
    const { sendEnquiryAction } = await import('@/lib/server/enquiry-actions');
    const r = await sendEnquiryAction(input(tripId));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.form).toMatch(/You are signed in with a staff or agent account/);
  });

  it('answers a limit with the way to My trips', async () => {
    // the action writes to the app's own database, so createEnquiry stands in here, refusing as a limit does
    vi.resetModules();
    vi.doMock('@/lib/server/enquiries', async (importOriginal) => {
      const real = await importOriginal<typeof import('@/lib/server/enquiries')>();
      return { ...real, createEnquiry: async () => Promise.reject(new real.EnquiryError({ form: 'Over the limit.' }, undefined, true)) };
    });
    try {
      guard.currentUser.mockResolvedValue({ id: 7, role: 'customer', name: 'Meena R', busId: null });
      const { sendEnquiryAction } = await import('@/lib/server/enquiry-actions');
      expect(await sendEnquiryAction(input(1))).toEqual({ ok: false, errors: { form: 'Over the limit.' }, existingId: undefined, myTrips: true });
    } finally {
      vi.doUnmock('@/lib/server/enquiries');
      vi.resetModules();
    }
  });
});

describe('enquiry limits from Settings', () => {
  it('follows the seats, open-per-trip, open-ahead and per-day caps set by the admin', async () => {
    const w = await world();
    const owner = await addUser('Owner', 'admin');
    await saveSettings({ enquiryMaxSeats: 1 }, owner, db);
    let e = await refused(createEnquiry(input(w.tripId), w.meena, NOW, db));
    expect(e.fields.seats).toBe('One enquiry can ask for at most 1 seat.');

    await saveSettings({ enquiryMaxSeats: 6, enquiryMaxOpenPerTrip: 1 }, owner, db);
    await createEnquiry(input(w.tripId, { seats: ['S1'], passengers: [passenger()] }), w.meena, NOW, db);
    e = await refused(createEnquiry(input(w.tripId, { seats: ['S2'], passengers: [passenger()] }), w.meena, new Date(NOW.getTime() + 2 * MIN), db));
    expect(e.fields.form).toContain('You already have 1 open enquiry for this bus.');

    await saveSettings({ enquiryMaxOpenPerTrip: 10, enquiryMaxOpenAhead: 1 }, owner, db);
    const other = await addTrip(w.busId, w.routeId, new Date(NIGHT_BUS.getTime() + 24 * 60 * MIN));
    e = await refused(createEnquiry(input(other, { seats: ['S2'], passengers: [passenger()] }), w.meena, new Date(NOW.getTime() + 4 * MIN), db));
    expect(e.fields.form).toContain('You have 1 open enquiry for trips still to come.');

    await saveSettings({ enquiryMaxOpenAhead: 50, enquiryMaxPerDay: 1 }, owner, db);
    e = await refused(createEnquiry(input(other, { seats: ['S3'], passengers: [passenger()] }), w.meena, new Date(NOW.getTime() + 6 * MIN), db));
    expect(e.fields.form).toContain('You have sent 1 enquiry in the last 24 hours');
  });
});

describe('days to book ahead', () => {
  it('refuses an enquiry for a bus that boards past the last day on sale', async () => {
    const w = await world();
    const owner = await addUser('Owner', 'admin');
    await saveSettings({ bookAheadDays: 7 }, owner, db);
    // Tue 24 Nov + 7 days is Tue 1 Dec: a bus on 2 Dec is not on sale yet, one on 1 Dec is
    const far = await addTrip(w.busId, w.routeId, new Date('2026-12-02T16:00:00Z'));
    const e = await refused(createEnquiry(input(far), w.meena, NOW, db));
    expect(e.fields.form).toBe('This date is not on sale yet. We sell seats up to 7 days ahead, so up to Tue, 1 Dec.');
    const near = await addTrip(w.busId, w.routeId, new Date('2026-12-01T16:00:00Z'));
    expect((await createEnquiry(input(near), w.meena, NOW, db)).id).toBeGreaterThan(0);
  });
});
