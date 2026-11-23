import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, buses, fares, routes, schedules, seats, stops, surcharges, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { parseActivityData } from '@/lib/server/activity';
import {
  FareError,
  SurchargeError,
  deleteSurcharge,
  getFareGrid,
  listSurcharges,
  saveFares,
  saveSurcharge,
  type SurchargeInput,
} from '@/lib/server/fares';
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

/** Chennai (0 min) → Trichy (300) → Madurai (480). */
async function addRoute(name = 'Chennai to Madurai') {
  const [res] = await db.insert(routes).values({ name });
  const routeId = Number(res.insertId);
  await db.insert(stops).values([
    { routeId, seq: 0, city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
    { routeId, seq: 1, city: 'Trichy', point: 'Central Bus Stand', minutesFromStart: 300 },
    { routeId, seq: 2, city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 480 },
  ]);
  return routeId;
}

async function addBus(code: string, kinds: ('seater' | 'lower' | 'upper')[]) {
  const [res] = await db.insert(buses).values({ code, name: `Bus ${code}`, amenities: [] });
  const busId = Number(res.insertId);
  await db.insert(seats).values(
    kinds.map((k, i) => ({
      busId,
      label: `S${i + 1}`,
      kind: k === 'seater' ? ('seater' as const) : ('sleeper' as const),
      deck: k === 'upper' ? ('upper' as const) : ('lower' as const),
      row: i * 2,
      col: 0,
    })),
  );
  return busId;
}

async function caught<E extends Error>(promise: Promise<unknown>, kind: new (...args: never[]) => E): Promise<E> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(kind);
  return error as E;
}

describe('getFareGrid', () => {
  it('lists every pair of stops in order, with each cell’s fare or null', async () => {
    const routeId = await addRoute();
    await db.insert(fares).values({ routeId, fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 80000 });
    const grid = await getFareGrid(routeId, db);

    expect(grid!.pairs.map((p) => `${p.fromCity} → ${p.toCity}`)).toEqual(['Chennai → Trichy', 'Chennai → Madurai', 'Trichy → Madurai']);
    expect(grid!.pairs[1]).toMatchObject({ fromSeq: 0, toSeq: 2, fromMinutes: 0, toMinutes: 480 });
    expect(grid!.cells['0-2-seater']).toBe(80000);
    expect(grid!.cells['0-1-seater']).toBeNull();
    expect(grid!.cells['0-2-sleeper_upper']).toBeNull();
    expect(Object.keys(grid!.cells)).toHaveLength(9);
  });

  it('says which seat classes the route’s buses have', async () => {
    const routeId = await addRoute();
    expect((await getFareGrid(routeId, db))!.classes).toEqual([]);
    const busId = await addBus('bus_101', ['seater', 'upper']);
    await db.insert(schedules).values({ busId, routeId, departTime: '21:30', weekdays: 127, dateFrom: '2026-11-21', dateTo: '2026-12-31' });
    await addBus('bus_102', ['lower']); // runs elsewhere
    expect((await getFareGrid(routeId, db))!.classes).toEqual(['seater', 'sleeper_upper']);
  });

  it('is null for no such route', async () => {
    expect(await getFareGrid(999, db)).toBeNull();
  });
});

describe('saveFares', () => {
  it('replaces the route’s fares with the ones sent and logs save_fares', async () => {
    const owner = await addAdmin();
    const routeId = await addRoute();
    await db.insert(fares).values({ routeId, fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 45000 });
    await saveFares(
      routeId,
      [
        { fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 80000 },
        { fromSeq: 1, toSeq: 2, seatClass: 'sleeper_lower', amountPaise: 50000 },
      ],
      owner,
      db,
    );
    const grid = await getFareGrid(routeId, db);
    expect(grid!.cells['0-2-seater']).toBe(80000);
    expect(grid!.cells['1-2-sleeper_lower']).toBe(50000);
    expect(grid!.cells['0-1-seater']).toBeNull(); // blank = not sold

    const [log] = await db.select().from(activityLog);
    expect(log).toMatchObject({ userId: owner, action: 'save_fares', entity: 'route', entityId: routeId });
    expect(parseActivityData(log.data)).toEqual({ name: 'Chennai to Madurai', fares: 2 });
  });

  it('logs nothing when nothing changed', async () => {
    const owner = await addAdmin();
    const routeId = await addRoute();
    const rows = [{ fromSeq: 0, toSeq: 2, seatClass: 'seater' as const, amountPaise: 80000 }];
    await saveFares(routeId, rows, owner, db);
    await saveFares(routeId, rows, owner, db);
    expect(await db.select().from(activityLog)).toHaveLength(1);
  });

  it('refuses less than ₹10 and part rupees, by the cell, saving nothing', async () => {
    const owner = await addAdmin();
    const routeId = await addRoute();
    const e = await caught(
      saveFares(
        routeId,
        [
          { fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 80000 },
          { fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 500 },
          { fromSeq: 1, toSeq: 2, seatClass: 'seater', amountPaise: 30050 },
        ],
        owner,
        db,
      ),
      FareError,
    );
    expect(e.fields['0-1-seater']).toBe('At least ₹10');
    expect(e.fields['1-2-seater']).toBe('Whole rupees only');
    expect(await db.select().from(fares)).toHaveLength(0);
  });

  it('refuses pairs that are not on the route or the wrong way round, and unknown classes', async () => {
    const owner = await addAdmin();
    const routeId = await addRoute();
    const bad = async (row: Record<string, unknown>) =>
      (await caught(saveFares(routeId, [row as never], owner, db), FareError)).message;
    expect(await bad({ fromSeq: 2, toSeq: 1, seatClass: 'seater', amountPaise: 1000 })).toMatch(/stops/i);
    expect(await bad({ fromSeq: 0, toSeq: 5, seatClass: 'seater', amountPaise: 1000 })).toMatch(/stops/i);
    expect(await bad({ fromSeq: 0, toSeq: 2, seatClass: 'royal', amountPaise: 1000 })).toMatch(/class/i);
  });

  it('refuses when the stops changed since the grid was opened', async () => {
    const owner = await addAdmin();
    const routeId = await addRoute();
    const grid = await getFareGrid(routeId, db);
    const ids = grid!.stopIds;
    await saveFares(routeId, [], owner, db, { stopIds: ids });
    const e = await caught(saveFares(routeId, [], owner, db, { stopIds: [...ids].reverse() }), FareError);
    expect(e.fields.form).toMatch(/stops on this route have changed/);
  });

  it('refuses a route that does not exist', async () => {
    const owner = await addAdmin();
    expect((await caught(saveFares(999, [], owner, db), FareError)).fields.form).toBe('No route with that id');
  });
});

const PONGAL: SurchargeInput = {
  name: '  Pongal ',
  percent: 20,
  dateFrom: '2027-01-13',
  dateTo: '2027-01-16',
  weekdays: null,
  routeId: null,
  busId: null,
  isActive: true,
};

describe('surcharges', () => {
  it('adds, lists with the route and bus, updates and deletes, logging each', async () => {
    const owner = await addAdmin();
    const routeId = await addRoute();
    const busId = await addBus('bus_101', ['seater']);

    const id = await saveSurcharge(PONGAL, owner, db);
    let [rule] = await listSurcharges(db);
    expect(rule).toMatchObject({ id, name: 'Pongal', percent: 20, dateFrom: '2027-01-13', dateTo: '2027-01-16', weekdays: null, isActive: true });

    await saveSurcharge({ ...PONGAL, id, percent: 25, weekdays: 1 | 64, routeId, busId }, owner, db);
    [rule] = await listSurcharges(db);
    expect(rule).toMatchObject({ id, percent: 25, weekdays: 65, routeId, routeName: 'Chennai to Madurai', busId, busCode: 'bus_101' });

    await deleteSurcharge(id, owner, db);
    expect(await listSurcharges(db)).toEqual([]);

    const log = await db.select().from(activityLog);
    expect(log.map((l) => [l.action, l.entity, l.entityId])).toEqual([
      ['create_surcharge', 'surcharge', id],
      ['update_surcharge', 'surcharge', id],
      ['delete_surcharge', 'surcharge', id],
    ]);
  });

  it('keeps no weekdays (or all of them) as no weekday limit', async () => {
    const owner = await addAdmin();
    const id = await saveSurcharge({ ...PONGAL, weekdays: 0 }, owner, db);
    const [row] = await db.select().from(surcharges).where(eq(surcharges.id, id));
    expect(row.weekdays).toBeNull();
  });

  it('checks the percent is 1 to 100 and the dates run forwards', async () => {
    const owner = await addAdmin();
    const fields = async (input: Partial<SurchargeInput>) => (await caught(saveSurcharge({ ...PONGAL, ...input }, owner, db), SurchargeError)).fields;
    expect((await fields({ percent: 0 })).percent).toBe('Enter a percent from 1 to 100');
    expect((await fields({ percent: 101 })).percent).toBe('Enter a percent from 1 to 100');
    expect((await fields({ percent: 12.5 })).percent).toBe('Enter a percent from 1 to 100');
    expect((await fields({ dateTo: '2027-01-12' })).dateTo).toBe('Make the end on or after the start');
    expect((await fields({ dateFrom: '2027-02-30' })).dateFrom).toBe('Pick a real date');
    expect((await fields({ name: '   ' })).name).toBe('Give it a name, like Pongal or Weekend');
    expect((await fields({ routeId: 999 })).routeId).toBe('That route no longer exists');
    expect((await fields({ busId: 999 })).busId).toBe('That bus no longer exists');
    expect(await db.select().from(surcharges)).toHaveLength(0);
  });

  it('refuses changing or deleting a surcharge that is gone', async () => {
    const owner = await addAdmin();
    expect((await caught(saveSurcharge({ ...PONGAL, id: 999 }, owner, db), SurchargeError)).fields.form).toBe('That surcharge no longer exists');
    expect((await caught(deleteSurcharge(999, owner, db), SurchargeError)).fields.form).toBe('That surcharge no longer exists');
  });
});

describe('activity wording', () => {
  it('says fares and surcharge changes in plain words', async () => {
    const userId = await addAdmin();
    const t0 = new Date('2026-11-23T05:00:00Z').getTime();
    const actions: [string, string, Record<string, unknown>][] = [
      ['save_fares', 'route', { name: 'Chennai to Madurai', fares: 9 }],
      ['create_surcharge', 'surcharge', { name: 'Pongal' }],
      ['update_surcharge', 'surcharge', { name: 'Pongal', changed: ['percent'], isActive: true }],
      ['update_surcharge', 'surcharge', { name: 'Pongal', changed: ['isActive'], isActive: false }],
      ['update_surcharge', 'surcharge', { name: 'Pongal', changed: ['isActive'], isActive: true }],
      ['delete_surcharge', 'surcharge', { name: 'Pongal' }],
    ];
    await db.insert(activityLog).values(
      actions.map(([action, entity, data], i) => ({ userId, action, entity, entityId: 3, data, createdAt: new Date(t0 + i * 60_000) })),
    );
    expect((await recentActivity(10, db)).map((e) => e.text)).toEqual([
      'deleted the surcharge Pongal',
      'switched on the surcharge Pongal',
      'switched off the surcharge Pongal',
      'updated the surcharge Pongal',
      'added the surcharge Pongal',
      'saved the fares of Chennai to Madurai',
    ]);
  });
});
