import { afterAll, beforeEach, describe, expect, it } from 'vitest';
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
  deck: 'main' as const,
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

  it('rejects two stops with the same seq on one route', async () => {
    const [res] = await db.insert(routes).values({ name: 'Hyderabad to Vijayawada', isActive: true });
    const routeId = Number(res.insertId);
    const stop = { routeId, seq: 0, city: 'Hyderabad', point: 'MGBS', minutesFromStart: 0 };
    await db.insert(stops).values(stop);
    await expect(db.insert(stops).values({ ...stop, city: 'Other' })).rejects.toThrow();
  });
});
