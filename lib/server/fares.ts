import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, fares, routes, schedules, seats, stops, surcharges, trips } from '@/lib/db/schema';
import { logActivity } from '@/lib/server/activity';
import { EVERY_DAY, MIN_FARE_PAISE, SEAT_CLASSES, fareKey, seatClassOf, type FareRow, type SeatClass } from '@/lib/domain/fares';

/* Fares and surcharges, set by an admin from /admin/fares and /admin/surcharges. A fare is kept per
   route, per pair of stops (by their place on the route, seq) and per seat class; a pair with no
   fare is not sold. Surcharges add a percent on chosen dates and/or weekdays, optionally on one
   route or bus (applySurcharge picks the highest that applies). Every change takes the person
   making it (for the activity log) and the database last, defaulting to the app's own. */

const NO_ROUTE = 'No route with that id';
const STALE = 'The stops on this route have changed since the page opened. Reload it and try again.';
const NO_SURCHARGE = 'That surcharge no longer exists';
/** ₹1,00,000: far above any bus fare, so a slip of the keyboard is caught. */
const MAX_FARE_PAISE = 10_000_000;

/* ---------- fares ---------- */

export type FarePair = {
  fromSeq: number;
  toSeq: number;
  fromCity: string;
  toCity: string;
  fromPoint: string;
  toPoint: string;
  fromMinutes: number;
  toMinutes: number;
};

export type FareGrid = {
  routeId: number;
  routeName: string;
  /** The stop ids in order, sent back on save so a grid made for other stops is refused. */
  stopIds: number[];
  stops: { seq: number; minutesFromStart: number }[];
  /** Every pair of stops, from before to, by where it starts then where it ends. */
  pairs: FarePair[];
  /** Paise by "from-to-class", null when that pair is not sold in that class. */
  cells: Record<string, number | null>;
  /** The seat classes on the buses that run this route (scheduled or on trips), in grid order. */
  classes: SeatClass[];
};

/** Who changed what and why it cannot go through: messages by field ("form" or a fare key). */
export class FareError extends Error {
  readonly fields: Record<string, string>;

  constructor(fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Those fares could not be saved');
    this.name = 'FareError';
    this.fields = fields;
  }
}

/** Seat classes on the buses scheduled on, or with trips on, a route. */
async function classesOnRoute(routeId: number, database: DbOrTx): Promise<SeatClass[]> {
  const [scheduled, tripped] = await Promise.all([
    database.selectDistinct({ busId: schedules.busId }).from(schedules).where(eq(schedules.routeId, routeId)),
    database.selectDistinct({ busId: trips.busId }).from(trips).where(eq(trips.routeId, routeId)),
  ]);
  const busIds = [...new Set([...scheduled, ...tripped].map((b) => b.busId))];
  if (busIds.length === 0) return [];
  const kinds = await database.selectDistinct({ kind: seats.kind, deck: seats.deck }).from(seats).where(inArray(seats.busId, busIds));
  const have = new Set(kinds.map(seatClassOf));
  return SEAT_CLASSES.filter((c) => have.has(c));
}

/** The fares grid of one route, or null if there is no such route. */
export async function getFareGrid(routeId: number, database: DbOrTx = appDb): Promise<FareGrid | null> {
  if (!Number.isSafeInteger(routeId) || routeId <= 0) return null;
  const [route] = await database.select({ id: routes.id, name: routes.name }).from(routes).where(eq(routes.id, routeId)).limit(1);
  if (!route) return null;

  const [own, saved, classes] = await Promise.all([
    database
      .select({ id: stops.id, seq: stops.seq, city: stops.city, point: stops.point, minutes: stops.minutesFromStart })
      .from(stops)
      .where(eq(stops.routeId, routeId))
      .orderBy(asc(stops.seq)),
    database.select().from(fares).where(eq(fares.routeId, routeId)),
    classesOnRoute(routeId, database),
  ]);

  const pairs: FarePair[] = [];
  const cells: Record<string, number | null> = {};
  own.forEach((from, i) => {
    for (const to of own.slice(i + 1)) {
      pairs.push({
        fromSeq: from.seq,
        toSeq: to.seq,
        fromCity: from.city,
        toCity: to.city,
        fromPoint: from.point,
        toPoint: to.point,
        fromMinutes: from.minutes,
        toMinutes: to.minutes,
      });
      for (const cls of SEAT_CLASSES) cells[fareKey(from.seq, to.seq, cls)] = null;
    }
  });
  for (const f of saved) {
    const key = fareKey(f.fromSeq, f.toSeq, f.seatClass);
    if (key in cells) cells[key] = f.amountPaise;
  }

  return {
    routeId: route.id,
    routeName: route.name,
    stopIds: own.map((s) => s.id),
    stops: own.map((s) => ({ seq: s.seq, minutesFromStart: s.minutes })),
    pairs,
    cells,
    classes,
  };
}

const isClass = (value: unknown): value is SeatClass => SEAT_CLASSES.includes(value as SeatClass);

/**
 * Save a route's whole grid: the rows sent replace every fare the route had (a pair left out is
 * not sold). Amounts are whole rupees, at least ₹10. With `stopIds` (from getFareGrid), a grid
 * made for stops that have since changed is refused. Logs `save_fares`; no change, no entry.
 */
export async function saveFares(
  routeId: number,
  rows: FareRow[],
  actorId: number,
  database: DbOrTx = appDb,
  options: { stopIds?: number[] } = {},
): Promise<void> {
  if (!Number.isSafeInteger(routeId) || routeId <= 0) throw new FareError({ form: NO_ROUTE });
  const list = Array.isArray(rows) ? rows : [];

  await database.transaction(async (tx) => {
    const [route] = await tx.select({ id: routes.id, name: routes.name }).from(routes).where(eq(routes.id, routeId)).for('update');
    if (!route) throw new FareError({ form: NO_ROUTE });

    const own = await tx.select({ id: stops.id, seq: stops.seq }).from(stops).where(eq(stops.routeId, routeId)).orderBy(asc(stops.seq));
    if (options.stopIds && (options.stopIds.length !== own.length || own.some((s, i) => s.id !== options.stopIds![i]))) {
      throw new FareError({ form: STALE });
    }
    const seqs = new Set(own.map((s) => s.seq));

    const errors: Record<string, string> = {};
    const seen = new Set<string>();
    for (const r of list) {
      const from = r?.fromSeq;
      const to = r?.toSeq;
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || !seqs.has(from) || !seqs.has(to) || from >= to) {
        errors.form ??= 'Some fares are for stops that are not on this route. Reload the page and try again.';
        continue;
      }
      if (!isClass(r.seatClass)) {
        errors.form ??= 'Some fares are for a seat class that does not exist';
        continue;
      }
      const key = fareKey(from, to, r.seatClass);
      if (seen.has(key)) {
        errors.form ??= 'Some fares were sent twice. Reload the page and try again.';
        continue;
      }
      seen.add(key);
      const amount = r.amountPaise;
      if (!Number.isSafeInteger(amount)) errors[key] = 'Enter an amount in rupees';
      else if (amount % 100 !== 0) errors[key] = 'Whole rupees only';
      else if (amount < MIN_FARE_PAISE) errors[key] = 'At least ₹10';
      else if (amount > MAX_FARE_PAISE) errors[key] = 'Keep it under ₹1,00,000';
    }
    if (Object.keys(errors).length > 0) throw new FareError(errors);

    const before = await tx.select().from(fares).where(eq(fares.routeId, routeId));
    const wasByKey = new Map(before.map((f) => [fareKey(f.fromSeq, f.toSeq, f.seatClass), f.amountPaise]));
    const same = before.length === list.length && list.every((r) => wasByKey.get(fareKey(r.fromSeq, r.toSeq, r.seatClass)) === r.amountPaise);
    if (same) return;

    await tx.delete(fares).where(eq(fares.routeId, routeId));
    if (list.length > 0) {
      await tx
        .insert(fares)
        .values(list.map((r) => ({ routeId, fromSeq: r.fromSeq, toSeq: r.toSeq, seatClass: r.seatClass, amountPaise: r.amountPaise })));
    }
    await logActivity(actorId, 'save_fares', 'route', routeId, { name: route.name, fares: list.length }, tx);
  });
}

/* ---------- surcharges ---------- */

export type SurchargeRow = {
  id: number;
  name: string;
  percent: number;
  dateFrom: string | null;
  dateTo: string | null;
  weekdays: number | null;
  routeId: number | null;
  routeName: string | null;
  busId: number | null;
  busCode: string | null;
  isActive: boolean;
};

export type SurchargeInput = {
  id?: number;
  name: string;
  percent: number;
  dateFrom: string | null;
  dateTo: string | null;
  weekdays: number | null;
  routeId: number | null;
  busId: number | null;
  isActive: boolean;
};

export type SurchargeField = 'name' | 'percent' | 'dateFrom' | 'dateTo' | 'weekdays' | 'routeId' | 'busId' | 'form';
export type SurchargeErrors = Partial<Record<SurchargeField, string>>;

export class SurchargeError extends Error {
  readonly fields: SurchargeErrors;

  constructor(fields: SurchargeErrors) {
    super(Object.values(fields)[0] ?? 'That surcharge could not be saved');
    this.name = 'SurchargeError';
    this.fields = fields;
  }
}

/** Every surcharge, the ones in use first, then by when they start (open-ended first) and name. */
export async function listSurcharges(database: DbOrTx = appDb): Promise<SurchargeRow[]> {
  const rows = await database
    .select({
      id: surcharges.id,
      name: surcharges.name,
      percent: surcharges.percent,
      dateFrom: surcharges.dateFrom,
      dateTo: surcharges.dateTo,
      weekdays: surcharges.weekdays,
      routeId: surcharges.routeId,
      routeName: routes.name,
      busId: surcharges.busId,
      busCode: buses.code,
      isActive: surcharges.isActive,
    })
    .from(surcharges)
    .leftJoin(routes, eq(routes.id, surcharges.routeId))
    .leftJoin(buses, eq(buses.id, surcharges.busId))
    .orderBy(desc(surcharges.isActive), asc(surcharges.dateFrom), asc(surcharges.name), asc(surcharges.id));
  return rows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
}

/** A real calendar day as YYYY-MM-DD, or false. */
function realDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && y <= 2100 && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d;
}

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const idOrNull = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);

type CleanSurcharge = Omit<SurchargeInput, 'id'>;

async function checkSurcharge(input: SurchargeInput, database: DbOrTx): Promise<CleanSurcharge> {
  const errors: SurchargeErrors = {};
  const name = (typeof input.name === 'string' ? input.name : '').replace(/\s+/g, ' ').trim();
  if (!name) errors.name = 'Give it a name, like Pongal or Weekend';
  else if (name.length > 100) errors.name = 'Use a shorter name';

  const percent = input.percent;
  if (!Number.isSafeInteger(percent) || percent < 1 || percent > 100) errors.percent = 'Enter a percent from 1 to 100';

  const dateFrom = blankToNull(input.dateFrom);
  const dateTo = blankToNull(input.dateTo);
  if (dateFrom && !realDate(dateFrom)) errors.dateFrom = 'Pick a real date';
  if (dateTo && !realDate(dateTo)) errors.dateTo = 'Pick a real date';
  else if (dateFrom && dateTo && !errors.dateFrom && dateTo < dateFrom) errors.dateTo = 'Make the end on or after the start';

  const mask = input.weekdays;
  let weekdays: number | null = null;
  if (mask !== null && mask !== undefined) {
    if (!Number.isSafeInteger(mask) || mask < 0 || mask > EVERY_DAY) errors.weekdays = 'Pick the days again';
    else weekdays = mask === 0 || mask === EVERY_DAY ? null : mask;
  }

  const routeId = idOrNull(input.routeId);
  const busId = idOrNull(input.busId);
  const [route, bus] = await Promise.all([
    routeId ? database.select({ id: routes.id }).from(routes).where(eq(routes.id, routeId)).limit(1) : Promise.resolve([{}]),
    busId ? database.select({ id: buses.id }).from(buses).where(eq(buses.id, busId)).limit(1) : Promise.resolve([{}]),
  ]);
  if (route.length === 0) errors.routeId = 'That route no longer exists';
  if (bus.length === 0) errors.busId = 'That bus no longer exists';

  if (Object.keys(errors).length > 0) throw new SurchargeError(errors);
  return { name, percent, dateFrom, dateTo, weekdays, routeId, busId, isActive: input.isActive !== false };
}

/**
 * Add a surcharge, or change one (with `id`). Name, a whole percent from 1 to 100, optional dates
 * (end on or after start), optional weekdays (none or all = any day), optional route and bus.
 * Logs `create_surcharge` or `update_surcharge` (with what changed; no change, no entry). Returns the id.
 */
export async function saveSurcharge(input: SurchargeInput, actorId: number, database: DbOrTx = appDb): Promise<number> {
  const id = input?.id;
  if (id !== undefined && (!Number.isSafeInteger(id) || id <= 0)) throw new SurchargeError({ form: NO_SURCHARGE });

  return database.transaction(async (tx) => {
    const clean = await checkSurcharge(input ?? ({} as SurchargeInput), tx);
    if (id === undefined) {
      const [res] = await tx.insert(surcharges).values(clean);
      const newId = Number(res.insertId);
      await logActivity(actorId, 'create_surcharge', 'surcharge', newId, { name: clean.name, percent: clean.percent }, tx);
      return newId;
    }

    const [current] = await tx.select().from(surcharges).where(eq(surcharges.id, id)).for('update');
    if (!current) throw new SurchargeError({ form: NO_SURCHARGE });
    const was: CleanSurcharge = {
      name: current.name,
      percent: current.percent,
      dateFrom: current.dateFrom,
      dateTo: current.dateTo,
      weekdays: current.weekdays,
      routeId: current.routeId,
      busId: current.busId,
      isActive: Boolean(current.isActive),
    };
    const changed = (Object.keys(clean) as (keyof CleanSurcharge)[]).filter((k) => clean[k] !== was[k]);
    if (changed.length === 0) return id;
    await tx.update(surcharges).set(clean).where(eq(surcharges.id, id));
    await logActivity(actorId, 'update_surcharge', 'surcharge', id, { name: clean.name, changed, isActive: clean.isActive }, tx);
    return id;
  });
}

/** Remove a surcharge for good. Past bookings keep the percent they were sold at. Logs `delete_surcharge`. */
export async function deleteSurcharge(id: number, actorId: number, database: DbOrTx = appDb): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new SurchargeError({ form: NO_SURCHARGE });
  await database.transaction(async (tx) => {
    const [current] = await tx.select({ id: surcharges.id, name: surcharges.name }).from(surcharges).where(eq(surcharges.id, id)).for('update');
    if (!current) throw new SurchargeError({ form: NO_SURCHARGE });
    await tx.delete(surcharges).where(eq(surcharges.id, id));
    await logActivity(actorId, 'delete_surcharge', 'surcharge', id, { name: current.name }, tx);
  });
}

/** Buses for the surcharge picker: code, A to Z. */
export async function busChoices(database: DbOrTx = appDb): Promise<{ id: number; code: string }[]> {
  return database.select({ id: buses.id, code: buses.code }).from(buses).orderBy(asc(buses.code));
}
