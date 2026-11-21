import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { buses, seats, stops, routes } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function addBus(code: string) {
  const [res] = await db.insert(buses).values({ code, name: code, amenities: [], isActive: true });
  return Number(res.insertId);
}

const seat = (busId: number, label: string, col: number) => ({
  busId,
  label,
  kind: 'seater' as const,
  deck: 'lower' as const,
  row: 0,
  col,
  isQuota: false,
});

describe('schema constraints', () => {
  it('rejects a second seat with the same label on one bus', async () => {
    const busId = await addBus('bus_101');
    await db.insert(seats).values(seat(busId, '1A', 0));
    await expect(db.insert(seats).values(seat(busId, '1A', 1))).rejects.toThrow();
  });

  it('allows the same seat label on two different buses', async () => {
    const a = await addBus('bus_101');
    const b = await addBus('bus_102');
    await db.insert(seats).values(seat(a, '1A', 0));
    await expect(db.insert(seats).values(seat(b, '1A', 0))).resolves.toBeDefined();
  });

  it('keeps a bus type, pattern, AC flag, registration and make', async () => {
    const [res] = await db.insert(buses).values({
      code: 'bus_201',
      name: 'Kaveri Express',
      amenities: ['Blanket'],
      isActive: true,
      isAc: true,
      busType: 'seater_sleeper',
      seatPattern: '2+1',
      registration: 'TN 01 AB 1234',
      makeModel: 'Ashok Leyland Oyster',
    });
    const [bus] = await db.select().from(buses).where(eq(buses.id, Number(res.insertId)));
    expect(bus).toMatchObject({ isAc: true, busType: 'seater_sleeper', seatPattern: '2+1', registration: 'TN 01 AB 1234', makeModel: 'Ashok Leyland Oyster' });
  });

  it('defaults a bus to a non-AC 2+2 seater with no registration', async () => {
    const id = await addBus('bus_202');
    const [bus] = await db.select().from(buses).where(eq(buses.id, id));
    expect(bus).toMatchObject({ isAc: false, busType: 'seater', seatPattern: '2+2', registration: null, makeModel: null });
  });

  it('marks a seat single unless it is half of a double berth', async () => {
    const busId = await addBus('bus_101');
    await db.insert(seats).values([
      { busId, label: 'U1', kind: 'sleeper', deck: 'upper', row: 0, col: 0 },
      { busId, label: 'U2', kind: 'sleeper', deck: 'upper', row: 0, col: 2, isDouble: true },
    ]);
    const rows = await db.select({ label: seats.label, isDouble: seats.isDouble }).from(seats).orderBy(seats.label);
    expect(rows).toEqual([
      { label: 'U1', isDouble: false },
      { label: 'U2', isDouble: true },
    ]);
  });

  it('has only the lower and upper decks', async () => {
    const busId = await addBus('bus_101');
    await expect(
      db.execute(sql`INSERT INTO seats (bus_id, label, kind, deck, \`row\`, col) VALUES (${busId}, 'S1', 'seater', 'main', 0, 0)`),
    ).rejects.toThrow();
  });

  it('rejects two stops with the same seq on one route', async () => {
    const [res] = await db.insert(routes).values({ name: 'Hyderabad to Vijayawada', isActive: true });
    const routeId = Number(res.insertId);
    const stop = { routeId, seq: 0, city: 'Hyderabad', point: 'MGBS', minutesFromStart: 0 };
    await db.insert(stops).values(stop);
    await expect(db.insert(stops).values({ ...stop, city: 'Other' })).rejects.toThrow();
  });
});
