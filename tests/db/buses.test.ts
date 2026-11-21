import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, busPhotos, seats, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { generateLayout } from '@/lib/domain/generateLayout';
import type { BusType, SeatPattern } from '@/lib/domain/layout';
import { parseActivityData } from '@/lib/server/activity';
import { BusError, createBusWithLayout, getBus, listBuses, parseAmenities, type CreateBusInput } from '@/lib/server/buses';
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
  it('gives each bus its type line, seat summary, photos, cover and conductor', async () => {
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
      conductor: { name: 'Suresh' },
      isActive: true,
    });
    expect(list[1]).toMatchObject({
      typeLine: 'Non-AC Seater 2+2',
      summary: '41 seats',
      photos: 0,
      coverPath: null,
      conductor: null,
      isActive: false,
    });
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
