import { and, asc, countDistinct, eq, gt, gte, inArray, max, ne, sql } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, fares, routes, seatLegs, stops, trips } from '@/lib/db/schema';
import { logActivity } from '@/lib/server/activity';
import { longerJourneyClash } from '@/lib/server/schedules';
import { MAX_ROUTE_MINUTES, MAX_STOPS, defaultRouteName, formatDuration, tidyCity, tidyPoint } from '@/lib/domain/routes';
import { mirrorFarePair, reverseStops } from '@/lib/domain/plan';

/* Routes: the stops a bus calls at, in order, each a city, a boarding or drop point and the minutes
   from the first stop. Fares, schedules, search and the seat map all count stops by their place on
   the route (seq, from 0), and booked seats (seat_legs) keep those numbers, so a stop that bookings
   rely on keeps its place. Only an admin changes routes, from /admin/routes. Every function takes the
   person making the change (for the activity log) and the database last, defaulting to the app's own. */

export type StopInput = { id?: number; city: string; point: string; minutesFromStart: number };

type StopPart = 'city' | 'point' | 'minutes';
export type RouteField = 'name' | 'isActive' | 'stops' | 'form' | `stop.${number}.${StopPart}`;
export type RouteErrors = Partial<Record<RouteField, string>>;

/** A change that cannot go through, with every field that needs fixing. The message is the first of them. */
export class RouteError extends Error {
  readonly fields: RouteErrors;

  constructor(fields: RouteErrors) {
    super(Object.values(fields)[0] ?? 'That route could not be saved');
    this.name = 'RouteError';
    this.fields = fields;
  }
}

const fail = (field: RouteField, message: string): never => {
  throw new RouteError({ [field]: message });
};

const NO_ROUTE = 'No route with that id';
const STALE = 'These stops have changed since the page opened. Reload it and try again.';

const trips_ = (n: number) => `${n} ${n === 1 ? 'trip' : 'trips'}`;

/* ---------- reading ---------- */

export type RouteSummary = {
  id: number;
  name: string;
  fromCity: string;
  toCity: string;
  stops: number;
  /** Minutes from the first stop to the last. */
  durationMin: number;
  /** Different buses on scheduled trips still to leave. */
  buses: number;
  isActive: boolean;
  /** Every stop's city in order, for searching the list. */
  cities: string[];
};

/** Every route, A to Z by name, with where it starts and ends and the buses running it. */
export async function listRoutes(database: DbOrTx = appDb): Promise<RouteSummary[]> {
  const now = new Date();
  const [list, allStops, running] = await Promise.all([
    database.select({ id: routes.id, name: routes.name, isActive: routes.isActive }).from(routes).orderBy(asc(routes.name), asc(routes.id)),
    database
      .select({ routeId: stops.routeId, city: stops.city, minutes: stops.minutesFromStart })
      .from(stops)
      .orderBy(asc(stops.routeId), asc(stops.seq)),
    database
      .select({ routeId: trips.routeId, n: countDistinct(trips.busId) })
      .from(trips)
      .where(and(eq(trips.status, 'scheduled'), gte(trips.departAt, now)))
      .groupBy(trips.routeId),
  ]);

  return list.map((r) => {
    const own = allStops.filter((s) => s.routeId === r.id);
    const first = own[0];
    const last = own[own.length - 1];
    return {
      id: r.id,
      name: r.name,
      fromCity: first?.city ?? '',
      toCity: own.length > 1 ? last.city : '',
      stops: own.length,
      durationMin: own.length > 1 ? last.minutes - first.minutes : 0,
      buses: Number(running.find((b) => b.routeId === r.id)?.n ?? 0),
      isActive: Boolean(r.isActive),
      cities: own.map((s) => s.city),
    };
  });
}

export type RouteStop = {
  id: number;
  seq: number;
  city: string;
  point: string;
  minutesFromStart: number;
  /** Trips with bookings that rely on this stop keeping its place (0 when it can move or go). */
  bookedTrips: number;
};

export type RouteDetail = {
  id: number;
  name: string;
  isActive: boolean;
  createdAt: Date;
  stops: RouteStop[];
  /** The last stop (seq) that booked seats use: it and every stop before it keep their place. Null with no bookings. */
  bookedUpTo: number | null;
  /** Scheduled trips still to leave. */
  upcomingTrips: number;
};

/**
 * How far along the route the seats sold or held on its trips reach: for each trip with any, the
 * last stop they use. Removing or moving a stop at or before that would shift their stop numbers.
 */
async function bookedReach(routeId: number, database: DbOrTx): Promise<number[]> {
  const rows = await database
    .select({ tripId: seatLegs.tripId, top: max(seatLegs.toSeq) })
    .from(seatLegs)
    .innerJoin(trips, eq(trips.id, seatLegs.tripId))
    .where(eq(trips.routeId, routeId))
    .groupBy(seatLegs.tripId);
  return rows.map((r) => Number(r.top ?? 0));
}

/** Trips whose bookings reach this stop or beyond. */
const tripsRelyingOn = (reach: number[], seq: number) => reach.filter((top) => top >= seq).length;

const stopColumns = {
  id: stops.id,
  seq: stops.seq,
  city: stops.city,
  point: stops.point,
  minutesFromStart: stops.minutesFromStart,
};

async function stopsOf(routeId: number, database: DbOrTx) {
  return database.select(stopColumns).from(stops).where(eq(stops.routeId, routeId)).orderBy(asc(stops.seq));
}

/** One route with its stops in order and what its bookings hold in place, or null if there is none. */
export async function getRoute(id: number, database: DbOrTx = appDb): Promise<RouteDetail | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [route] = await database
    .select({ id: routes.id, name: routes.name, isActive: routes.isActive, createdAt: routes.createdAt })
    .from(routes)
    .where(eq(routes.id, id))
    .limit(1);
  if (!route) return null;

  const [own, reach, [upcoming]] = await Promise.all([
    stopsOf(id, database),
    bookedReach(id, database),
    database
      .select({ n: sql<number>`count(*)` })
      .from(trips)
      .where(and(eq(trips.routeId, id), eq(trips.status, 'scheduled'), gte(trips.departAt, new Date()))),
  ]);

  return {
    id: route.id,
    name: route.name,
    isActive: Boolean(route.isActive),
    createdAt: route.createdAt,
    stops: own.map((s) => ({ ...s, bookedTrips: tripsRelyingOn(reach, s.seq) })),
    bookedUpTo: reach.length ? Math.max(...reach) : null,
    upcomingTrips: Number(upcoming?.n ?? 0),
  };
}

/** Every city on any route, once each, title-cased and A to Z: the editor's suggestions. */
export async function listCities(database: DbOrTx = appDb): Promise<string[]> {
  const rows = await database.selectDistinct({ city: stops.city }).from(stops);
  const cities = new Set(rows.map((r) => tidyCity(r.city)).filter(Boolean));
  return [...cities].sort((a, b) => a.localeCompare(b, 'en-IN'));
}

/* ---------- checking what was typed ---------- */

type CleanStop = { id: number | null; city: string; point: string; minutesFromStart: number };
type CleanRoute = { name: string; stops: CleanStop[] };

const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Tidy a route and note every problem, in the order the editor shows them. */
function checkRoute(input: { name?: unknown; stops?: unknown }): CleanRoute {
  const errors: RouteErrors = {};
  const list = Array.isArray(input.stops) ? (input.stops as unknown[]) : [];

  if (list.length < 2) errors.stops = 'A route needs at least two stops: where it starts and where it ends';
  else if (list.length > MAX_STOPS) errors.stops = `Keep a route to ${MAX_STOPS} stops`;

  const clean: CleanStop[] = list.slice(0, MAX_STOPS).map((raw) => {
    const s = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const id = typeof s.id === 'number' && Number.isSafeInteger(s.id) && s.id > 0 ? s.id : null;
    const minutes = typeof s.minutesFromStart === 'number' ? s.minutesFromStart : Number.NaN;
    return { id, city: tidyCity(str(s.city)), point: tidyPoint(str(s.point)), minutesFromStart: minutes };
  });

  const seen = new Map<string, number>();
  let lastGood: CleanStop | null = null;
  clean.forEach((s, i) => {
    if (!s.city) errors[`stop.${i}.city`] = 'Type the city';
    else if (s.city.length > 128) errors[`stop.${i}.city`] = 'Use a shorter city name';

    if (!s.point) errors[`stop.${i}.point`] = 'Type the boarding or drop point';
    else if (s.point.length > 191) errors[`stop.${i}.point`] = 'Use a shorter point name';
    else if (s.city) {
      const key = `${s.city}|${s.point}`.toLowerCase();
      const before = seen.get(key);
      if (before !== undefined) errors[`stop.${i}.point`] = `${s.city}, ${s.point} is already stop ${before + 1}`;
      else seen.set(key, i);
    }

    const m = s.minutesFromStart;
    if (i === 0) {
      if (m !== 0) errors[`stop.${i}.minutes`] = 'The first stop is where the route starts, at 0 h 0 min';
      else lastGood = s;
      return;
    }
    if (!Number.isSafeInteger(m) || m < 0) errors[`stop.${i}.minutes`] = 'Enter the time from the start in hours and minutes';
    else if (m > MAX_ROUTE_MINUTES) errors[`stop.${i}.minutes`] = 'Keep it within 48 hours of the start';
    else if (lastGood && m <= lastGood.minutesFromStart) {
      const prev: CleanStop = lastGood;
      errors[`stop.${i}.minutes`] = `Make this later than ${prev.city || `stop ${clean.indexOf(prev) + 1}`} (${formatDuration(prev.minutesFromStart)})`;
    } else lastGood = s;
  });

  let name = tidyPoint(str(input.name));
  if (!name && clean.length >= 2 && clean[0].city && clean[clean.length - 1].city) {
    name = defaultRouteName(clean[0].city, clean[clean.length - 1].city).slice(0, 191);
  }
  // a blank name with blank cities waits for the cities: their errors already stop the save
  if (name.length > 191) errors.name = 'Use a shorter name';

  if (Object.keys(errors).length > 0) {
    // name first, then the stops as the editor lists them
    const ordered: RouteErrors = {};
    if (errors.name) ordered.name = errors.name;
    for (const [k, v] of Object.entries(errors)) if (k !== 'name') ordered[k as RouteField] = v;
    throw new RouteError(ordered);
  }
  return { name, stops: clean };
}

/** Two routes with one name would be mixed up in every picker: say which one has it. */
async function checkNameFree(name: string, selfId: number | null, database: DbOrTx): Promise<void> {
  const same = and(sql`lower(${routes.name}) = ${name.toLowerCase()}`, selfId === null ? undefined : ne(routes.id, selfId));
  const [other] = await database.select({ name: routes.name }).from(routes).where(same).limit(1);
  if (other) fail('name', `There is already a route called ${other.name}`);
}

/* ---------- changing ---------- */

/**
 * Add a route with its stops (at least two; the first at 0 minutes, each later than the one
 * before; cities title-cased). With no name typed it is called "First city to Last city".
 * Logs `create_route`. Returns the new id.
 */
export async function createRoute(input: { name: string; stops: StopInput[] }, actorId: number, database: DbOrTx = appDb): Promise<number> {
  const route = checkRoute(input ?? {});
  return database.transaction(async (tx) => {
    await checkNameFree(route.name, null, tx);
    const [res] = await tx.insert(routes).values({ name: route.name, isActive: true });
    const id = Number(res.insertId);
    await tx.insert(stops).values(
      route.stops.map((s, seq) => ({ routeId: id, seq, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart })),
    );
    await logActivity(actorId, 'create_route', 'route', id, { name: route.name, stops: route.stops.length }, tx);
    return id;
  });
}

type SavedStop = Awaited<ReturnType<typeof stopsOf>>[number];

/**
 * Stops that booked seats rely on keep their place: none of them may go, move, or have a new
 * stop put before them. Everything after them is free, and their names and times can change.
 */
function checkBookedStops(old: SavedStop[], next: CleanStop[], reach: number[]): void {
  if (reach.length === 0) return;
  const upTo = Math.max(...reach);
  const held = old.filter((s) => s.seq <= upTo);

  for (const s of held) {
    if (!next.some((n) => n.id === s.id)) {
      fail('stops', `${s.city} has bookings on ${trips_(tripsRelyingOn(reach, s.seq))}, so it can’t be removed`);
    }
  }
  for (const s of held) {
    const at = next.findIndex((n) => n.id === s.id);
    if (at === s.seq) continue;
    if (next[s.seq]?.id === null) {
      const lastHeld = held[held.length - 1];
      fail('stops', `Add new stops after ${lastHeld.city}: earlier stops have bookings on ${trips_(reach.length)}`);
    }
    fail('stops', `${s.city} has bookings on ${trips_(tripsRelyingOn(reach, s.seq))}, so it can’t be moved`);
  }
}

/**
 * Fares are kept per pair of stops by their numbers: follow the stops to their new numbers, and
 * drop the fares to or from a stop that is gone, or whose stops are now the wrong way round.
 */
async function moveFares(routeId: number, newSeqOf: Map<number, number>, database: DbOrTx): Promise<void> {
  const current = await database.select().from(fares).where(eq(fares.routeId, routeId));
  if (current.length === 0) return;
  const moved = current
    .map((f) => ({ ...f, fromSeq: newSeqOf.get(f.fromSeq) ?? -1, toSeq: newSeqOf.get(f.toSeq) ?? -1 }))
    .filter((f) => f.fromSeq >= 0 && f.toSeq > f.fromSeq);
  await database.delete(fares).where(eq(fares.routeId, routeId));
  if (moved.length > 0) {
    await database.insert(fares).values(
      moved.map((f) => ({ routeId, fromSeq: f.fromSeq, toSeq: f.toSeq, seatClass: f.seatClass, amountPaise: f.amountPaise, createdAt: f.createdAt })),
    );
  }
}

/**
 * Save a route as the editor sends it: name, in use or not, and every stop in order (existing ones
 * with their id). Stops are numbered again from 0; stops that booked seats rely on must stay where
 * they are (see checkBookedStops). Fares follow their stops. A longer journey is refused when one of
 * the route's trips still to come would then run into its bus's next trip, or put its crew on two
 * buses at once. Logs `update_route` with what changed; no change, no entry.
 */
export async function saveRoute(
  id: number,
  input: { name: string; isActive: boolean; stops: StopInput[] },
  actorId: number,
  database: DbOrTx = appDb,
): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) fail('form', NO_ROUTE);
  const route = checkRoute(input ?? {});
  const isActive = input?.isActive !== false;

  const duration = route.stops[route.stops.length - 1].minutesFromStart;
  const now = new Date();

  await database.transaction(async (tx) => {
    // a longer journey checks the route's trips still to come against their buses' other trips: the
    // buses are locked first (ascending), the same order as every schedule change, then the route
    const [was] = await tx.select({ m: max(stops.minutesFromStart) }).from(stops).where(eq(stops.routeId, id));
    let lockedBuses: number[] = [];
    if (duration > Number(was?.m ?? 0)) {
      const running = await tx
        .selectDistinct({ busId: trips.busId })
        .from(trips)
        .where(and(eq(trips.routeId, id), eq(trips.status, 'scheduled'), gt(trips.departAt, now)));
      if (running.length > 0) {
        const locked = await tx
          .select({ id: buses.id })
          .from(buses)
          .where(inArray(buses.id, running.map((r) => r.busId)))
          .orderBy(asc(buses.id))
          .for('update');
        lockedBuses = locked.map((b) => b.id);
      }
    }

    const [current] = await tx
      .select({ id: routes.id, name: routes.name, isActive: routes.isActive })
      .from(routes)
      .where(eq(routes.id, id))
      .for('update');
    if (!current) fail('form', NO_ROUTE);

    const old = await tx.select(stopColumns).from(stops).where(eq(stops.routeId, id)).orderBy(asc(stops.seq)).for('update');
    const oldById = new Map(old.map((s) => [s.id, s]));
    const ids = route.stops.map((s) => s.id).filter((v): v is number => v !== null);
    if (ids.some((v) => !oldById.has(v)) || new Set(ids).size !== ids.length) fail('form', STALE);

    checkBookedStops(old, route.stops, await bookedReach(id, tx));
    await checkNameFree(route.name, id, tx);

    const stopsChanged =
      old.length !== route.stops.length ||
      route.stops.some((s, i) => {
        const was = old[i];
        return !was || s.id !== was.id || s.city !== was.city || s.point !== was.point || s.minutesFromStart !== was.minutesFromStart;
      });
    const changed = [
      ...(route.name !== current!.name ? ['name'] : []),
      ...(isActive !== Boolean(current!.isActive) ? ['isActive'] : []),
      ...(stopsChanged ? ['stops'] : []),
    ];
    if (changed.length === 0) return;

    if (route.name !== current!.name || isActive !== Boolean(current!.isActive)) {
      await tx.update(routes).set({ name: route.name, isActive }).where(eq(routes.id, id));
    }

    if (stopsChanged) {
      const newSeqOf = new Map<number, number>(); // old seq → new seq, for the stops that stay
      route.stops.forEach((s, i) => {
        if (s.id !== null) newSeqOf.set(oldById.get(s.id)!.seq, i);
      });
      const kept = new Set(ids);
      const gone = old.filter((s) => !kept.has(s.id)).map((s) => s.id);
      if (gone.length > 0 || old.some((s) => newSeqOf.get(s.seq) !== undefined && newSeqOf.get(s.seq) !== s.seq)) {
        await moveFares(id, newSeqOf, tx);
      }
      if (gone.length > 0) await tx.delete(stops).where(inArray(stops.id, gone));
      // out of the way first: (route, seq) is unique, so two stops trading places would collide
      if (ids.length > 0) await tx.update(stops).set({ seq: sql`-1 - ${stops.seq}` }).where(eq(stops.routeId, id));
      for (const [seq, s] of route.stops.entries()) {
        const values = { seq, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart };
        if (s.id !== null) await tx.update(stops).set(values).where(eq(stops.id, s.id));
        else await tx.insert(stops).values({ routeId: id, ...values });
      }
      // with the new stops written, every journey read from here is the new one
      const before = old.length ? Math.max(...old.map((s) => s.minutesFromStart)) : 0;
      if (duration > before) {
        const clash = await longerJourneyClash(id, duration, lockedBuses, now, tx);
        if (clash) fail('stops', clash);
      }
    }

    await logActivity(actorId, 'update_route', 'route', id, { name: route.name, changed, isActive }, tx);
  });
}

/* ---------- the way back, copies, and where a bus can go next ---------- */

/** A route's name, its in-use switch and its stops, read while it is locked against a change. */
async function lockedRoute(id: number, database: DbOrTx, mode: 'share' | 'update' = 'share') {
  if (!Number.isSafeInteger(id) || id <= 0) fail('form', NO_ROUTE);
  const [route] = await database.select({ id: routes.id, name: routes.name, isActive: routes.isActive }).from(routes).where(eq(routes.id, id)).for(mode);
  if (!route) fail('form', NO_ROUTE);
  return { ...route!, stops: await stopsOf(id, database) };
}

/** `base`, or `base (2)`, `base (3)` ... (with a word: `base (copy)`, `base (copy 2)`): the first no route has. */
async function freeName(base: string, database: DbOrTx, word?: string): Promise<string> {
  // a fleet has tens of routes, not thousands: read the names once
  const taken = new Set((await database.select({ name: routes.name }).from(routes)).map((r) => r.name.toLowerCase()));
  // the longest ending this can add (" (copy 999)"), cut from the base so every candidate fits in 191
  const room = 191 - (word ? ` (${word} 999)`.length : ' (999)'.length);
  const stem = base.length > room ? base.slice(0, room).trimEnd() : base;
  const candidates = word ? [`${stem} (${word})`] : [base.slice(0, 191).trimEnd()];
  for (let n = 2; n < 1000; n++) candidates.push(word ? `${stem} (${word} ${n})` : `${stem} (${n})`);
  return candidates.find((c) => !taken.has(c.toLowerCase())) ?? fail('name', 'Could not find a free name. Rename the older copies first.');
}

/** A new route with these stops (already tidy), numbered from 0. */
async function insertRoute(name: string, isActive: boolean, list: { city: string; point: string; minutesFromStart: number }[], database: DbOrTx) {
  const [res] = await database.insert(routes).values({ name, isActive });
  const id = Number(res.insertId);
  await database.insert(stops).values(list.map((s, seq) => ({ routeId: id, seq, city: s.city, point: s.point, minutesFromStart: s.minutesFromStart })));
  return id;
}

/**
 * The way back of a route: its stops in the other order with the same points, the last stop first at
 * 0 and each at (journey minus its old minutes), named "<last city> to <first city>" (or that with
 * a number, when taken; it can be renamed after). It starts with no fares. Logs `create_return_route`.
 */
export async function createReturnRoute(routeId: number, actorId: number, database: DbOrTx = appDb): Promise<number> {
  return database.transaction(async (tx) => {
    const from = await lockedRoute(routeId, tx);
    if (from.stops.length < 2) fail('stops', `${from.name} needs at least two stops first`);
    const back = reverseStops(from.stops);
    const name = await freeName(defaultRouteName(back[0].city, back[back.length - 1].city), tx);
    const id = await insertRoute(name, Boolean(from.isActive), back, tx);
    await logActivity(actorId, 'create_return_route', 'route', id, { name, fromId: from.id, fromName: from.name, stops: back.length }, tx);
    return id;
  });
}

/** A copy of a route with the same stops, named "<name> (copy)", to change into a new one. No fares. Logs `duplicate_route`. */
export async function duplicateRoute(routeId: number, actorId: number, database: DbOrTx = appDb): Promise<number> {
  return database.transaction(async (tx) => {
    const from = await lockedRoute(routeId, tx);
    if (from.stops.length === 0) fail('stops', `${from.name} has no stops to copy`);
    const name = await freeName(from.name, tx, 'copy');
    const id = await insertRoute(name, Boolean(from.isActive), from.stops, tx);
    await logActivity(actorId, 'duplicate_route', 'route', id, { name, fromId: from.id, fromName: from.name, stops: from.stops.length }, tx);
    return id;
  });
}

/**
 * Give a return route the fares of the route it reverses: each fare from stop a to b becomes the
 * fare from the mirrored b to the mirrored a, same class and amount. Only while the return route has
 * no fares, and only when its stops are that route's cities the other way round. Logs `save_fares`.
 * Returns how many fares were copied.
 */
export async function copyReversedFares(fromRouteId: number, toRouteId: number, actorId: number, database: DbOrTx = appDb): Promise<number> {
  return database.transaction(async (tx) => {
    // the target first (it is written), then the source
    const to = await lockedRoute(toRouteId, tx, 'update');
    const from = await lockedRoute(fromRouteId, tx);
    const n = from.stops.length;
    const mirrored = n >= 2 && to.stops.length === n && to.stops.every((s, i) => tidyCity(s.city) === tidyCity(from.stops[n - 1 - i].city));
    if (!mirrored) fail('form', `The stops of ${to.name} are not those of ${from.name} the other way round`);
    const [{ have }] = await tx.select({ have: sql<number>`count(*)` }).from(fares).where(eq(fares.routeId, toRouteId));
    if (Number(have) > 0) fail('form', `${to.name} already has fares. Change them on the Fares page.`);
    const source = await tx.select().from(fares).where(eq(fares.routeId, fromRouteId));
    if (source.length === 0) fail('form', `${from.name} has no fares to copy yet`);
    await tx.insert(fares).values(
      source.map((f) => ({ routeId: toRouteId, ...mirrorFarePair(f, n), seatClass: f.seatClass, amountPaise: f.amountPaise })),
    );
    await logActivity(actorId, 'save_fares', 'route', toRouteId, { name: to.name, fares: source.length, copiedFrom: from.name }, tx);
    return source.length;
  });
}

/** The routes in use (with two stops or more) that start at a city, whatever its case: "Next trip from Vellore". */
export async function routesStartingAt(city: string, database: DbOrTx = appDb): Promise<RouteSummary[]> {
  const want = tidyCity(city ?? '');
  if (!want) return [];
  return (await listRoutes(database)).filter((r) => r.isActive && r.stops >= 2 && tidyCity(r.fromCity) === want);
}

/**
 * How a route stands for fares: how many it has and, when it has none, a route whose stops are its
 * own the other way round that does (its fares can be copied across reversed). Read only.
 */
export async function faresHelp(routeId: number, database: DbOrTx = appDb): Promise<{ fares: number; reverse: { id: number; name: string; fares: number } | null }> {
  const counts = await database.select({ routeId: fares.routeId, n: sql<number>`count(*)` }).from(fares).groupBy(fares.routeId);
  const count = (id: number) => Number(counts.find((c) => c.routeId === id)?.n ?? 0);
  const own = count(routeId);
  if (own > 0) return { fares: own, reverse: null };
  const all = await listRoutes(database);
  const me = all.find((r) => r.id === routeId);
  if (!me || me.cities.length < 2) return { fares: 0, reverse: null };
  const back = [...me.cities].reverse().map(tidyCity).join('|');
  const match = all.find((r) => r.id !== routeId && count(r.id) > 0 && r.cities.map(tidyCity).join('|') === back);
  return { fares: 0, reverse: match ? { id: match.id, name: match.name, fares: count(match.id) } : null };
}
