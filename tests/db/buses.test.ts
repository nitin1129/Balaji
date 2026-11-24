import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { activityLog, buses, busPhotos, routes, schedules, seatLegs, seats, surcharges, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { generateLayout } from '@/lib/domain/generateLayout';
import type { BusType, SeatPattern } from '@/lib/domain/layout';
import { parseActivityData } from '@/lib/server/activity';
import {
  BusError,
  LayoutError,
  addBusPhoto,
  createBusWithLayout,
  createBusWithPhotos,
  deleteBus,
  getBus,
  listBuses,
  parseAmenities,
  removeBusPhoto,
  reorderBusPhotos,
  saveLayout,
  updateBus,
  type CreateBusInput,
  type SeatInput,
} from '@/lib/server/buses';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

// photos go to a throwaway folder: the env is read on first use, after this line
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busradio-bus-photos-'));
process.env.UPLOAD_DIR = uploadDir;

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

async function addAdmin() {
  const [res] = await db.insert(users).values({ role: 'admin', name: 'Owner', email: 'owner@bustickets.local', status: 'active' });
  return Number(res.insertId);
}

const BASE = { name: 'Kaveri Express', isAc: true, amenities: ['Charging point', 'Blanket'] };

/** What the generator makes, in the order the database hands it back (deck, row, column). */
const generated = (busType: BusType, pattern: SeatPattern, rows: number, fullBackRow?: boolean) =>
  generateLayout({ busType, pattern, rows, fullBackRow })
    .seats.map((s) => `${s.deck}:${s.label}@${s.row},${s.col}:${s.kind}${s.isDouble ? ':double' : ''}`)
    .sort();

async function savedSeats(busId: number) {
  const rows = await db.select().from(seats).where(eq(seats.busId, busId));
  return rows.map((s) => `${s.deck}:${s.label}@${s.row},${s.col}:${s.kind}${s.isDouble ? ':double' : ''}`).sort();
}

describe('createBusWithLayout', () => {
  const TYPES: { busType: BusType; pattern: SeatPattern; rows: number; count: number }[] = [
    { busType: 'seater', pattern: '2+2', rows: 10, count: 41 },
    { busType: 'seater', pattern: '2+1', rows: 12, count: 36 },
    { busType: 'sleeper', pattern: '2+1', rows: 6, count: 36 },
    { busType: 'sleeper', pattern: '1+1', rows: 6, count: 24 },
    { busType: 'seater_sleeper', pattern: '2+1', rows: 6, count: 48 },
  ];

  for (const t of TYPES) {
    it(`creates a ${t.busType} ${t.pattern} bus with the generated seats and logs create_bus`, async () => {
      const owner = await addAdmin();
      const id = await createBusWithLayout(
        { ...BASE, code: 'Bus_201', registration: ' tn 01 ab 1234 ', makeModel: 'Volvo 9600', busType: t.busType, pattern: t.pattern, rows: t.rows },
        owner,
        db,
      );

      const [bus] = await db.select().from(buses).where(eq(buses.id, id));
      expect(bus).toMatchObject({
        code: 'bus_201',
        name: 'Kaveri Express',
        isAc: true,
        busType: t.busType,
        seatPattern: t.pattern,
        registration: 'TN 01 AB 1234',
        makeModel: 'Volvo 9600',
        isActive: true,
      });
      expect(parseAmenities(bus.amenities)).toEqual(['Charging point', 'Blanket']);

      const saved = await savedSeats(id);
      expect(saved).toHaveLength(t.count);
      expect(saved).toEqual(generated(t.busType, t.pattern, t.rows));

      const log = await db.select().from(activityLog);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ userId: owner, action: 'create_bus', entity: 'bus', entityId: id });
      expect(parseActivityData(log[0].data)).toMatchObject({ code: 'bus_201', name: 'Kaveri Express', seats: t.count });
    });
  }

  it('leaves the 2+2 back row at four seats when the full back row is off', async () => {
    const owner = await addAdmin();
    const id = await createBusWithLayout(
      { ...BASE, code: 'bus_202', busType: 'seater', pattern: '2+2', rows: 10, fullBackRow: false },
      owner,
      db,
    );
    expect(await savedSeats(id)).toEqual(generated('seater', '2+2', 10, false));
    expect(await savedSeats(id)).toHaveLength(40);
  });

  it('refuses a bus number that is already used, naming the bus that has it, and adds nothing', async () => {
    const owner = await addAdmin();
    await createBusWithLayout({ ...BASE, code: 'bus_102', busType: 'sleeper', pattern: '2+1', rows: 6 }, owner, db);
    const again = createBusWithLayout({ ...BASE, name: 'Other', code: 'BUS_102', busType: 'seater', pattern: '2+2', rows: 10 }, owner, db);
    await expect(again).rejects.toBeInstanceOf(BusError);
    await expect(
      createBusWithLayout({ ...BASE, name: 'Other', code: 'bus_102', busType: 'seater', pattern: '2+2', rows: 10 }, owner, db),
    ).rejects.toThrow('That bus number is already used by Kaveri Express');
    expect(await db.select().from(buses)).toHaveLength(1);
    expect(await db.select().from(activityLog)).toHaveLength(1);
  });

  it('says which field is wrong: a badly formed number, a missing name, rows out of 2 to 20, a pattern the type lacks', async () => {
    const owner = await addAdmin();
    const ok = { ...BASE, code: 'bus_301', busType: 'sleeper' as BusType, pattern: '2+1' as SeatPattern, rows: 6 };
    const refused = async (input: Partial<CreateBusInput>, field: string) => {
      const error = await createBusWithLayout({ ...ok, ...input }, owner, db).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BusError);
      expect((error as BusError).field).toBe(field);
      return (error as BusError).message;
    };
    expect(await refused({ code: 'bus 301!' }, 'code')).toMatch(/letters, digits/);
    expect(await refused({ code: '' }, 'code')).toMatch(/bus number/i);
    expect(await refused({ name: '   ' }, 'name')).toMatch(/name/i);
    expect(await refused({ rows: 1 }, 'rows')).toMatch(/2 to 20/);
    expect(await refused({ rows: 21 }, 'rows')).toMatch(/2 to 20/);
    expect(await refused({ rows: 2.5 }, 'rows')).toMatch(/2 to 20/);
    expect(await refused({ busType: 'seater_sleeper', pattern: '1+1' }, 'pattern')).toMatch(/2\+1/);
    expect(await refused({ busType: 'minibus' as BusType }, 'busType')).toBeTruthy();
    expect(await refused({ registration: 'X'.repeat(21) }, 'registration')).toMatch(/20/);
    expect(await db.select().from(buses)).toHaveLength(0);
    expect(await db.select().from(seats)).toHaveLength(0);
  });

  it('refuses a bus whose AC was not answered', async () => {
    const owner = await addAdmin();
    const input = { ...BASE, code: 'bus_302', busType: 'seater', pattern: '2+2', rows: 10, isAc: undefined };
    const error = await createBusWithLayout(input as unknown as CreateBusInput, owner, db).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BusError);
    expect((error as BusError).field).toBe('isAc');
    expect(await db.select().from(buses)).toHaveLength(0);
  });

  it('tidies the amenities: trimmed, no repeats, no blanks', async () => {
    const owner = await addAdmin();
    const id = await createBusWithLayout(
      { ...BASE, code: 'bus_401', busType: 'seater', pattern: '2+1', rows: 4, amenities: [' CCTV ', 'cctv', '', 'Toilet'] },
      owner,
      db,
    );
    expect((await getBus(id, db))?.amenities).toEqual(['CCTV', 'Toilet']);
  });
});

describe('listBuses', () => {
  it('gives each bus its type line, seat summary, photos, cover and usual conductors', async () => {
    const owner = await addAdmin();
    const mixed = await createBusWithLayout({ ...BASE, code: 'bus_101', name: 'Bus 101', busType: 'seater_sleeper', pattern: '2+1', rows: 6 }, owner, db);
    const day = await createBusWithLayout({ ...BASE, code: 'bus_103', name: 'Vaigai Day Liner', isAc: false, busType: 'seater', pattern: '2+2', rows: 10 }, owner, db);
    await db.update(buses).set({ isActive: false }).where(eq(buses.id, day));
    await db.insert(busPhotos).values([
      { busId: mixed, path: 'bus-photos/second.jpg', sort: 1 },
      { busId: mixed, path: 'bus-photos/cover.jpg', sort: 0 },
    ]);
    await db.insert(users).values([
      { role: 'conductor', name: 'Suresh', phone: '9840012345', busId: mixed, status: 'active' },
      { role: 'conductor', name: 'Old Hand', phone: '9840012346', busId: day, status: 'disabled' },
      { role: 'conductor', name: 'Murugan K', phone: '9840012347', busId: mixed, status: 'active' },
    ]);

    const list = await listBuses(db);
    expect(list.map((b) => b.code)).toEqual(['bus_101', 'bus_103']);
    expect(list[0]).toMatchObject({
      id: mixed,
      name: 'Bus 101',
      typeLine: 'AC Seater + Sleeper 2+1',
      summary: '24 sleepers (6 lower, 18 upper) + 24 seats',
      seatCount: 48,
      photos: 2,
      coverPath: 'bus-photos/cover.jpg',
      isActive: true,
    });
    expect(list[1]).toMatchObject({
      typeLine: 'Non-AC Seater 2+2',
      summary: '41 seats',
      photos: 0,
      coverPath: null,
      conductors: [],
      isActive: false,
    });
    // several conductors may share a bus: all of them, by name
    expect(list[0].conductors.map((c) => c.name)).toEqual(['Murugan K', 'Suresh']);
  });

  it('is empty with no buses', async () => {
    expect(await listBuses(db)).toEqual([]);
  });
});

describe('getBus', () => {
  it('returns the bus with its seats, the decks their seats need, and its photos in order', async () => {
    const owner = await addAdmin();
    const id = await createBusWithLayout({ ...BASE, code: 'bus_102', busType: 'sleeper', pattern: '2+1', rows: 6 }, owner, db);
    await db.insert(busPhotos).values([
      { busId: id, path: 'bus-photos/b.jpg', sort: 1 },
      { busId: id, path: 'bus-photos/a.jpg', sort: 0 },
    ]);

    const bus = await getBus(id, db);
    expect(bus).toMatchObject({
      id,
      code: 'bus_102',
      name: 'Kaveri Express',
      isAc: true,
      busType: 'sleeper',
      pattern: '2+1',
      typeLine: 'AC Sleeper 2+1',
      amenities: ['Charging point', 'Blanket'],
      isActive: true,
    });
    expect(bus!.decks).toEqual({ lower: { rows: 12, cols: 4 }, upper: { rows: 12, cols: 4 } });
    expect(bus!.seats).toHaveLength(36);
    expect(bus!.seats[0]).toMatchObject({ label: 'L1', kind: 'sleeper', deck: 'lower', row: 0, col: 0, isDouble: false, isQuota: false });
    expect(bus!.seats.find((s) => s.label === 'U2')).toMatchObject({ deck: 'upper', col: 2, isDouble: true });
    expect(typeof bus!.seats[0].id).toBe('number');
    expect(bus!.photos.map((p) => p.path)).toEqual(['bus-photos/a.jpg', 'bus-photos/b.jpg']);
  });

  it('gives a seater bus an empty upper deck', async () => {
    const owner = await addAdmin();
    const id = await createBusWithLayout({ ...BASE, code: 'bus_103', busType: 'seater', pattern: '2+2', rows: 10 }, owner, db);
    expect((await getBus(id, db))!.decks).toEqual({ lower: { rows: 10, cols: 5 }, upper: { rows: 0, cols: 0 } });
  });

  it('is null for a bus that does not exist', async () => {
    expect(await getBus(999, db)).toBeNull();
    expect(await getBus(-1, db)).toBeNull();
  });
});

describe('parseAmenities', () => {
  it('reads json text (MariaDB) and arrays (MySQL), and ignores anything else', () => {
    expect(parseAmenities('["CCTV","Toilet"]')).toEqual(['CCTV', 'Toilet']);
    expect(parseAmenities(['CCTV', 3, null])).toEqual(['CCTV']);
    expect(parseAmenities('not json')).toEqual([]);
    expect(parseAmenities(null)).toEqual([]);
  });
});

// ---------- the bus page: layout, details, photos, delete ----------

/** A mixed bus (bus_101's shape): lower L1-L6 and S1-S24, upper U1-U18. */
async function mixedBus(owner: number, code = 'bus_101') {
  return createBusWithLayout({ ...BASE, code, name: 'Bus 101', busType: 'seater_sleeper', pattern: '2+1', rows: 6 }, owner, db);
}

/** The bus's seats as the editor would send them back: ids kept. */
async function asSent(busId: number): Promise<SeatInput[]> {
  const bus = await getBus(busId, db);
  return bus!.seats.map(({ id, label, kind, deck, row, col, isQuota, isDouble }) => ({ id, label, kind, deck, row, col, isQuota, isDouble }));
}

/** Book one seat of this bus on a new trip (a seat leg). */
async function bookSeat(busId: number, label: string) {
  const [r] = await db.insert(routes).values({ name: 'Chennai to Madurai' });
  const [t] = await db.insert(trips).values({ busId, routeId: Number(r.insertId), departAt: new Date('2026-12-01T15:30:00Z') });
  const [seat] = await db.select().from(seats).where(and(eq(seats.busId, busId), eq(seats.label, label)));
  await db.insert(seatLegs).values({ tripId: Number(t.insertId), seatId: seat.id, fromSeq: 0, toSeq: 1, kind: 'booked' });
  return { tripId: Number(t.insertId), routeId: Number(r.insertId), seatId: seat.id };
}

const layoutError = async (run: Promise<unknown>) => {
  const error = await run.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(LayoutError);
  return (error as LayoutError).problems;
};

describe('saveLayout', () => {
  it('adds, renames and marks quota in one go, and logs update_layout', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const sent = await asSent(id);
    const s1 = sent.find((s) => s.label === 'S1')!;
    s1.label = 'W1';
    s1.isQuota = true;
    // a new berth row at the back of the upper deck: a single and a double
    sent.push({ label: 'U19', kind: 'sleeper', deck: 'upper', row: 12, col: 0 });
    sent.push({ label: 'U20', kind: 'sleeper', deck: 'upper', row: 12, col: 2, isDouble: true });
    sent.push({ label: 'U21', kind: 'sleeper', deck: 'upper', row: 12, col: 3, isDouble: true });

    await saveLayout(id, sent, owner, db);

    const bus = (await getBus(id, db))!;
    expect(bus.seats).toHaveLength(51);
    expect(bus.seats.find((s) => s.id === s1.id)).toMatchObject({ label: 'W1', isQuota: true, row: 0, col: 2 });
    expect(bus.seats.find((s) => s.label === 'U20')).toMatchObject({ deck: 'upper', row: 12, col: 2, isDouble: true });
    expect(bus.decks.upper).toEqual({ rows: 14, cols: 4 });
    const log = (await db.select().from(activityLog)).filter((l) => l.action === 'update_layout');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ userId: owner, entity: 'bus', entityId: id });
    expect(parseActivityData(log[0].data)).toMatchObject({ seats: 51 });
  });

  it('swaps two labels and two places without tripping the unique keys', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const sent = await asSent(id);
    const a = sent.find((s) => s.label === 'S1')!;
    const b = sent.find((s) => s.label === 'S2')!;
    [a.label, b.label] = ['S2', 'S1'];
    [a.col, b.col] = [b.col, a.col];
    await saveLayout(id, sent, owner, db);
    const bus = (await getBus(id, db))!;
    expect(bus.seats.find((s) => s.id === a.id)).toMatchObject({ label: 'S2', col: 3 });
    expect(bus.seats.find((s) => s.id === b.id)).toMatchObject({ label: 'S1', col: 2 });
  });

  it('refuses to remove a seat that has bookings: "S4 has bookings, so it can\'t be removed"', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    await bookSeat(id, 'S4');
    // the editor is told which seats have bookings, so it can say so before saving
    const before = (await getBus(id, db))!.seats;
    expect(before.filter((s) => s.hasBookings).map((s) => s.label)).toEqual(['S4']);
    const sent = (await asSent(id)).filter((s) => s.label !== 'S4');
    const problems = await layoutError(saveLayout(id, sent, owner, db));
    expect(problems).toEqual(["S4 has bookings, so it can't be removed"]);
    expect((await getBus(id, db))!.seats).toHaveLength(48);
    expect((await db.select().from(activityLog)).filter((l) => l.action === 'update_layout')).toHaveLength(0);
  });

  it('refuses to move a berth with bookings from the lower to the upper deck', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    await bookSeat(id, 'L1');
    const sent = await asSent(id);
    const l1 = sent.find((s) => s.label === 'L1')!;
    // an empty place on the upper deck, behind the last berth row
    Object.assign(l1, { deck: 'upper', row: 12, col: 0 });
    const problems = await layoutError(saveLayout(id, sent, owner, db));
    expect(problems).toEqual(["L1 has bookings, so it can't move to the other deck"]);
    expect((await getBus(id, db))!.seats.find((s) => s.label === 'L1')).toMatchObject({ deck: 'lower', row: 0, col: 0 });
  });

  it('refuses to turn a seat with bookings into a berth, or a berth into a seat', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    await bookSeat(id, 'S4');
    const sent = await asSent(id);
    // same id, same deck, two free rows at the back: only the kind changes
    Object.assign(sent.find((s) => s.label === 'S4')!, { kind: 'sleeper', row: 12, col: 2 });
    expect(await layoutError(saveLayout(id, sent, owner, db))).toEqual(["S4 has bookings, so it can't change to a berth"]);

    const other = await mixedBus(owner, 'bus_102');
    await bookSeat(other, 'L1');
    const again = await asSent(other);
    Object.assign(again.find((s) => s.label === 'L1')!, { kind: 'seater' });
    expect(await layoutError(saveLayout(other, again, owner, db))).toEqual(["L1 has bookings, so it can't change to a seat"]);
    expect((await getBus(other, db))!.seats.find((s) => s.label === 'L1')).toMatchObject({ kind: 'sleeper' });
  });

  it('keeps the bus type in step with the seats it saves', async () => {
    const owner = await addAdmin();
    const id = await createBusWithLayout({ ...BASE, code: 'bus_103', busType: 'seater', pattern: '2+2', rows: 4 }, owner, db);
    const sent = await asSent(id);
    // a seater bus gains berths upstairs: now a seater + sleeper
    sent.push({ label: 'U1', kind: 'sleeper', deck: 'upper', row: 0, col: 0 });
    sent.push({ label: 'U2', kind: 'sleeper', deck: 'upper', row: 0, col: 2 });
    await saveLayout(id, sent, owner, db);
    expect(await getBus(id, db)).toMatchObject({ busType: 'seater_sleeper', pattern: '2+2', typeLine: 'AC Seater + Sleeper 2+2' });

    // the seats go: berths only, a sleeper
    await saveLayout(id, (await asSent(id)).filter((s) => s.kind === 'sleeper'), owner, db);
    expect(await getBus(id, db)).toMatchObject({ busType: 'sleeper', typeLine: 'AC Sleeper 2+2' });
    expect((await db.select().from(buses).where(eq(buses.id, id)))[0].seatPattern).toBe('2+2');
    const log = (await db.select().from(activityLog)).filter((l) => l.action === 'update_layout');
    expect(parseActivityData(log[1].data)).toMatchObject({ busType: 'sleeper' });
  });

  it('lets a seat with bookings be renamed and moved on its own deck', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const { seatId } = await bookSeat(id, 'S4');
    const sent = await asSent(id);
    const s4 = sent.find((s) => s.id === seatId)!;
    s4.label = 'S4A';
    s4.row = 12; // a new last row of the lower deck
    await saveLayout(id, sent, owner, db);
    expect((await getBus(id, db))!.seats.find((s) => s.id === seatId)).toMatchObject({ label: 'S4A', deck: 'lower', row: 12 });
  });

  it("refuses an overlap in the layout rules' own words, and changes nothing", async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const sent = await asSent(id);
    // a seat on the second half of berth L1
    sent.push({ label: 'S99', kind: 'seater', deck: 'lower', row: 1, col: 0 });
    const problems = await layoutError(saveLayout(id, sent, owner, db));
    expect(problems).toContain('S99 overlaps berth L1');
    expect((await getBus(id, db))!.seats).toHaveLength(48);
  });

  it('accepts only the lower and upper decks and seats or berths, whatever the client sends', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const sent = await asSent(id);
    sent.push({ label: 'X1', kind: 'seater', deck: 'main' as never, row: 20, col: 0 });
    sent.push({ label: 'X2', kind: 'bench' as never, deck: 'lower', row: 21, col: 0 });
    const problems = await layoutError(saveLayout(id, sent, owner, db));
    expect(problems).toEqual(['X1 has an unknown deck or seat type', 'X2 has an unknown deck or seat type']);
  });

  it('checks every seat against the deck sizes it is sent, held to the largest grid', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const sent = await asSent(id);
    // the editor says the lower deck is 12 rows: a seat on row 13 is outside it
    const late = [...sent, { label: 'S30', kind: 'seater' as const, deck: 'lower' as const, row: 12, col: 2 }];
    const decks = { lower: { rows: 12, cols: 4 }, upper: { rows: 12, cols: 4 } };
    expect(await layoutError(saveLayout(id, { seats: late, decks }, owner, db))).toEqual(['S30 is outside the lower deck']);
    // sizes past the largest grid are held to it: a berth on the last grid row runs past it
    const huge = { lower: { rows: 9999, cols: 99 }, upper: { rows: 9999, cols: 99 } };
    const tail = [...sent, { label: 'U99', kind: 'sleeper' as const, deck: 'upper' as const, row: 39, col: 0 }];
    expect(await layoutError(saveLayout(id, { seats: tail, decks: huge }, owner, db))).toEqual(['U99 runs past the last row of the upper deck']);
    // with sizes that fit, it saves
    await saveLayout(id, { seats: late, decks: { lower: { rows: 13, cols: 4 }, upper: { rows: 12, cols: 4 } } }, owner, db);
    expect((await getBus(id, db))!.seats).toHaveLength(49);
  });

  it('refuses a seat id that belongs to another bus', async () => {
    const owner = await addAdmin();
    const a = await mixedBus(owner, 'bus_101');
    const b = await mixedBus(owner, 'bus_102');
    const theirs = (await asSent(b))[0];
    const sent = [...(await asSent(a)), { ...theirs, label: 'Z1', deck: 'upper' as const, row: 12, col: 0 }];
    expect(await layoutError(saveLayout(a, sent, owner, db))).toEqual(['Z1 belongs to another bus. Reload the page and try again.']);
  });

  it('opens a saved layout that breaks the rules, with its problems, and saves the repair', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    // a migrated berth sitting on the second half of another: the editor must show it, not refuse to open
    const [l2] = await db.select().from(seats).where(and(eq(seats.busId, id), eq(seats.label, 'L2')));
    await db.update(seats).set({ row: 1 }).where(eq(seats.id, l2.id));

    const bus = (await getBus(id, db))!;
    expect(bus.seats).toHaveLength(48);
    expect(bus.problems).toEqual(['L2 overlaps berth L1']);

    const sent = await asSent(id);
    sent.find((s) => s.id === l2.id)!.row = 2;
    await saveLayout(id, sent, owner, db);
    expect((await getBus(id, db))!.problems).toEqual([]);
  });
});

describe('updateBus', () => {
  it('round-trips the name, registration, make and model, AC, amenities and in service, and logs update_bus', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    await updateBus(
      id,
      {
        name: ' Kaveri  Night ',
        registration: 'tn 09 bx 4410',
        makeModel: 'Ashok Leyland Oyster',
        isAc: false,
        amenities: ['Toilet', ' toilet', 'CCTV'],
        isActive: false,
      },
      owner,
      db,
    );
    expect(await getBus(id, db)).toMatchObject({
      name: 'Kaveri Night',
      registration: 'TN 09 BX 4410',
      makeModel: 'Ashok Leyland Oyster',
      isAc: false,
      typeLine: 'Non-AC Seater + Sleeper 2+1',
      amenities: ['Toilet', 'CCTV'],
      isActive: false,
    });
    await updateBus(id, { name: 'Kaveri Night', registration: '', makeModel: '', isAc: true, amenities: [], isActive: true }, owner, db);
    expect(await getBus(id, db)).toMatchObject({ registration: null, makeModel: null, isAc: true, amenities: [], isActive: true });
    const log = (await db.select().from(activityLog)).filter((l) => l.action === 'update_bus');
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ userId: owner, entity: 'bus', entityId: id });
  });

  it('says which field is wrong, and needs AC answered', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const refused = async (patch: Record<string, unknown>) => {
      const input = { name: 'Bus 101', isAc: true, amenities: [], isActive: true, ...patch };
      const error = await updateBus(id, input as never, owner, db).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BusError);
      return (error as BusError).field;
    };
    expect(await refused({ name: '  ' })).toBe('name');
    expect(await refused({ registration: 'X'.repeat(21) })).toBe('registration');
    expect(await refused({ isAc: undefined })).toBe('isAc');
    expect(await refused({ isActive: 'yes' })).toBe('isActive');
    expect((await getBus(id, db))!.name).toBe('Bus 101');
  });

  it('refuses a bus that does not exist', async () => {
    const owner = await addAdmin();
    await expect(updateBus(999, { name: 'X', isAc: true, amenities: [], isActive: true }, owner, db)).rejects.toThrow('That bus does not exist');
  });
});

// a real 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const png = (name = 'bus.png') => new File([new Uint8Array(PNG)], name, { type: 'image/png' });

describe('bus photos', () => {
  it('adds photos after the last one, reorders them and removes one with its file, logging each', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const a = await addBusPhoto(id, png('a.png'), owner, db);
    const b = await addBusPhoto(id, png('b.png'), owner, db);
    expect([a.sort, b.sort]).toEqual([0, 1]);
    expect(fs.existsSync(path.join(uploadDir, a.path))).toBe(true);

    await reorderBusPhotos(id, [b.id, a.id], owner, db);
    expect((await getBus(id, db))!.photos.map((p) => p.id)).toEqual([b.id, a.id]);

    expect(await removeBusPhoto(b.id, owner, db)).toBe(id);
    expect(fs.existsSync(path.join(uploadDir, b.path))).toBe(false);
    expect((await getBus(id, db))!.photos.map((p) => p.id)).toEqual([a.id]);
    expect(await removeBusPhoto(b.id, owner, db)).toBeNull();

    const actions = (await db.select().from(activityLog)).map((l) => l.action).filter((x) => x !== 'create_bus');
    expect(actions).toEqual(['add_photo', 'add_photo', 'reorder_photos', 'remove_photo']);
  });

  it('refuses an order that does not name every photo once', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const a = await addBusPhoto(id, png(), owner, db);
    await addBusPhoto(id, png(), owner, db);
    await expect(reorderBusPhotos(id, [a.id, a.id], owner, db)).rejects.toThrow(/photos changed/);
  });

  it('refuses a file that is not an image and stores nothing', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    await expect(addBusPhoto(id, new File(['hello'], 'x.png'), owner, db)).rejects.toThrow('Only JPEG, PNG or WebP images');
    expect(await db.select().from(busPhotos)).toHaveLength(0);
  });
});

describe('createBusWithPhotos', () => {
  it('creates the bus first, then saves each good photo in order, and reports the ones it could not save', async () => {
    const owner = await addAdmin();
    const notAnImage = new File(['just some text'], 'side.jpg', { type: 'image/jpeg' });
    const { busId, photoErrors } = await createBusWithPhotos(
      { ...BASE, code: 'bus_105', busType: 'seater', pattern: '2+2', rows: 10 },
      [png('front.png'), notAnImage, png('inside.png')],
      owner,
      db,
    );
    const bus = await getBus(busId, db);
    expect(bus).not.toBeNull();
    expect(bus!.seats).toHaveLength(41);
    expect(bus!.photos).toHaveLength(2);
    expect(bus!.photos.map((p) => p.sort)).toEqual([0, 1]);
    expect(photoErrors).toEqual([{ name: 'side.jpg', message: 'Only JPEG, PNG or WebP images' }]);
    const actions = (await db.select().from(activityLog)).map((l) => l.action);
    expect(actions).toEqual(['create_bus', 'add_photo', 'add_photo']);
  });

  it('makes nothing when the bus itself is refused', async () => {
    const owner = await addAdmin();
    await expect(
      createBusWithPhotos({ ...BASE, code: '', busType: 'seater', pattern: '2+2', rows: 10 }, [png()], owner, db),
    ).rejects.toBeInstanceOf(BusError);
    expect(await db.select().from(buses)).toHaveLength(0);
    expect(await db.select().from(busPhotos)).toHaveLength(0);
  });

  it('takes at most 12 photos and says so for the rest', async () => {
    const owner = await addAdmin();
    const files = Array.from({ length: 13 }, (_, i) => png(`p${i + 1}.png`));
    const { busId, photoErrors } = await createBusWithPhotos({ ...BASE, code: 'bus_106', busType: 'seater', pattern: '2+2', rows: 10 }, files, owner, db);
    expect((await getBus(busId, db))!.photos).toHaveLength(12);
    expect(photoErrors).toEqual([{ name: 'p13.png', message: 'A bus can have up to 12 photos. Remove one first.' }]);
  });
});

describe('deleteBus', () => {
  it('refuses a bus with a trip, a conductor, a schedule or a surcharge', async () => {
    const owner = await addAdmin();
    const withTrip = await mixedBus(owner, 'bus_101');
    const { routeId } = await bookSeat(withTrip, 'S1');
    await expect(deleteBus(withTrip, owner, db)).rejects.toThrow('This bus has a trip. Take it out of service instead of deleting it.');

    const withConductor = await mixedBus(owner, 'bus_102');
    await db.insert(users).values({ role: 'conductor', name: 'Suresh', phone: '9840012345', busId: withConductor, status: 'active' });
    await expect(deleteBus(withConductor, owner, db)).rejects.toThrow('Suresh has this as their usual bus. Change it on their page first.');

    const withSchedule = await mixedBus(owner, 'bus_103');
    await db
      .insert(schedules)
      .values({ busId: withSchedule, routeId, departTime: '21:00', weekdays: 127, dateFrom: '2026-12-01', dateTo: '2026-12-31' });
    await expect(deleteBus(withSchedule, owner, db)).rejects.toThrow(/schedule/i);

    const withSurcharge = await mixedBus(owner, 'bus_104');
    await db.insert(surcharges).values({ name: 'Pongal', percent: 10, busId: withSurcharge });
    await expect(deleteBus(withSurcharge, owner, db)).rejects.toThrow(/surcharge/i);

    expect(await db.select().from(buses)).toHaveLength(4);
    expect((await db.select().from(activityLog)).filter((l) => l.action === 'delete_bus')).toHaveLength(0);
  });

  it('deletes a bus that never ran, with its seats, photos and files, and logs delete_bus', async () => {
    const owner = await addAdmin();
    const id = await mixedBus(owner);
    const photo = await addBusPhoto(id, png(), owner, db);
    await deleteBus(id, owner, db);
    expect(await db.select().from(buses)).toHaveLength(0);
    expect(await db.select().from(seats)).toHaveLength(0);
    expect(await db.select().from(busPhotos)).toHaveLength(0);
    expect(fs.existsSync(path.join(uploadDir, photo.path))).toBe(false);
    const log = (await db.select().from(activityLog)).find((l) => l.action === 'delete_bus');
    expect(log).toMatchObject({ userId: owner, entity: 'bus', entityId: id });
    expect(parseActivityData(log!.data)).toMatchObject({ code: 'bus_101' });
  });
});
