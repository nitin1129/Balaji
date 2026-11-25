import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, max, or, type SQL } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, busPhotos, fares, routes, seatLegs, seats, stops, surcharges, trips } from '@/lib/db/schema';
import { seatClassOf, type FareRow, type SeatClass, type Surcharge } from '@/lib/domain/fares';
import { partFare } from '@/lib/domain/pricing';
import { busTypeLine, type BusType, type SeatPattern } from '@/lib/domain/layout';
import { tidyCity } from '@/lib/domain/routes';
import { expandSchedule } from '@/lib/domain/schedule';
import { seatState, type Leg } from '@/lib/domain/segments';
import { parseAmenities } from '@/lib/server/buses';
import { isDateKey } from '@/lib/server/schedules';
import { getSettings } from '@/lib/server/settings';
import { addDays } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';

/* The customer search: which of our buses run from one city to another on one India date, with the
   times at those two stops, the seats free for that part of the route and the lowest fare. Public:
   nothing here needs a login, and nothing here writes.

   A trip is listed under the India date it reaches the BOARDING stop, not the date it left its first
   stop: a bus leaving Chennai at 21:30 reaches Trichy at 03:00, so for Trichy it is the next day's bus.

   Shown: scheduled trips of buses in service that have not yet reached the boarding stop. A route
   switched off ("not in use") keeps its trips already scheduled, so they still show. Hidden:
   cancelled or departed trips, and every trip of a bus taken out of service.

   Free counts only seats free for the whole part asked about: no booking, no live hold or request
   overlapping it. Quota seats are the conductor's and never count. Seats free for only some of the
   part are counted apart, as `partly` (the conductor decides those, on the seat map). The fare is the
   lowest of the classes that still have a free seat (or of every class the bus has, when it is full).

   A surcharge goes by the India date the passenger BOARDS (the date the trip is listed under here),
   not the date the bus left its first stop. The seat map uses the same rule. */

export type FreeSeats = {
  seater: number;
  sleeper_lower: number;
  sleeper_upper: number;
  /** Free sleeper berths for one (not half of a double). */
  singles: number;
  /** Seats free for only some of the part asked about (not counted above). */
  partly: number;
};

export type TripResult = {
  tripId: number;
  bus: { code: string; name: string; typeLine: string; amenities: string[]; coverPath: string | null; isAc: boolean; busType: BusType };
  fromSeq: number;
  toSeq: number;
  fromPoint: string;
  toPoint: string;
  /** When the bus leaves the boarding stop (UTC instant; show it in India time). */
  departAt: Date;
  /** When it reaches the drop stop. */
  arriveAt: Date;
  durationMin: number;
  free: FreeSeats;
  /** Paise, surcharge included; null when the route has no fare for this part. */
  fareFrom: number | null;
  surchargePercent: number;
  /** The applied surcharge's name ("Pongal rush"); null when none applies. */
  surchargeName: string | null;
};

export type SearchQuery = { from: string; to: string; istDate: string };

const MIN = 60_000;
const DAY_MS = 86_400_000;

/** How a city is compared: tidied, then ignoring case ("  chennai " is "Chennai"). */
const cityKey = (text: string) => tidyCity(text).toLocaleLowerCase('en-IN');

/**
 * Every city a customer can search: the stops of routes in use, plus those of a route not in use
 * that still has scheduled trips, of a bus in service, that may yet reach a stop (left no longer ago
 * than the longest route takes). Tidied, once each, A to Z.
 */
export async function listCities(database: DbOrTx = appDb, now: Date = new Date()): Promise<string[]> {
  const [[longest], inUse] = await Promise.all([
    database.select({ minutes: max(stops.minutesFromStart) }).from(stops),
    database.selectDistinct({ routeId: routes.id }).from(routes).where(eq(routes.isActive, true)),
  ]);
  const since = new Date(now.getTime() - Number(longest?.minutes ?? 0) * MIN);
  const stillRunning = await database
    .selectDistinct({ routeId: trips.routeId })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(eq(trips.status, 'scheduled'), eq(buses.isActive, true), gt(trips.departAt, since)));
  const routeIds = [...new Set([...inUse, ...stillRunning].map((r) => r.routeId))];
  if (routeIds.length === 0) return [];
  const rows = await database.selectDistinct({ city: stops.city }).from(stops).where(inArray(stops.routeId, routeIds));
  const byKey = new Map<string, string>();
  for (const r of rows) {
    const city = tidyCity(r.city);
    if (city && !byKey.has(cityKey(city))) byKey.set(cityKey(city), city);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'en-IN'));
}

type StopRow = { routeId: number; seq: number; city: string; point: string; minutesFromStart: number };
type Part = { routeId: number; from: StopRow; to: StopRow; stops: StopRow[] };

/** On each route, the first stop in `from` and the first stop in `to` after it. */
function partsOf(rows: StopRow[], fromKey: string, toKey: string): Part[] {
  const out: Part[] = [];
  for (const [routeId, list] of group(rows, (s) => s.routeId)) {
    list.sort((a, b) => a.seq - b.seq);
    const from = list.find((s) => cityKey(s.city) === fromKey);
    const to = from && list.find((s) => s.seq > from.seq && cityKey(s.city) === toKey);
    if (from && to) out.push({ routeId, from, to, stops: list });
  }
  return out;
}

const NO_SEATS: FreeSeats = { seater: 0, sleeper_lower: 0, sleeper_upper: 0, singles: 0, partly: 0 };

/**
 * Our buses from one city to another on one India date (when they reach the boarding stop), soonest
 * first. Wrong direction, the same city twice, a city we do not serve or a bad date: an empty list.
 * A fixed handful of queries, however many trips and seats.
 */
export async function searchTrips(q: SearchQuery, now: Date = new Date(), database: DbOrTx = appDb): Promise<TripResult[]> {
  const fromKey = cityKey(typeof q.from === 'string' ? q.from : '');
  const toKey = cityKey(typeof q.to === 'string' ? q.to : '');
  if (!fromKey || !toKey || fromKey === toKey || !isDateKey(q.istDate)) return [];
  // seats are sold up to the admin's days ahead (Settings: bookAheadDays), counted from India's today
  const { bookAheadDays } = await getSettings(database);
  if (q.istDate > addDays(istDateKey(now), bookAheadDays)) return [];
  const [dayStart] = expandSchedule({ departTime: '00:00', weekdays: 127, dateFrom: q.istDate, dateTo: q.istDate });
  if (!dayStart) return [];

  // 1. every stop of every route (a short table), matched here so case and spacing never matter
  const stopRows = await database
    .select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, point: stops.point, minutesFromStart: stops.minutesFromStart })
    .from(stops)
    .orderBy(asc(stops.routeId), asc(stops.seq));
  const parts = partsOf(stopRows, fromKey, toKey);
  if (parts.length === 0) return [];
  const partOf = new Map(parts.map((p) => [p.routeId, p]));

  // 2. the trips that reach the boarding stop on that India day and have not reached it yet
  const windows: SQL[] = parts.map((p) => {
    const offset = p.from.minutesFromStart * MIN;
    const earliest = Math.max(dayStart.getTime(), now.getTime() + 1) - offset;
    return and(eq(trips.routeId, p.routeId), gte(trips.departAt, new Date(earliest)), lt(trips.departAt, new Date(dayStart.getTime() + DAY_MS - offset)))!;
  });
  const tripRows = await database
    .select({
      id: trips.id,
      routeId: trips.routeId,
      departAt: trips.departAt,
      busId: buses.id,
      code: buses.code,
      name: buses.name,
      amenities: buses.amenities,
      isAc: buses.isAc,
      busType: buses.busType,
      seatPattern: buses.seatPattern,
    })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .where(and(eq(trips.status, 'scheduled'), eq(buses.isActive, true), or(...windows)))
    .orderBy(asc(trips.id));
  if (tripRows.length === 0) return [];

  // 3. everything the counts and fares need, for all those trips at once
  const tripIds = tripRows.map((t) => t.id);
  const busIds = [...new Set(tripRows.map((t) => t.busId))];
  const routeIds = [...new Set(tripRows.map((t) => t.routeId))];
  const [seatRows, legRows, fareRows, ruleRows, photoRows] = await Promise.all([
    database
      .select({ id: seats.id, busId: seats.busId, kind: seats.kind, deck: seats.deck, isQuota: seats.isQuota, isDouble: seats.isDouble })
      .from(seats)
      .where(inArray(seats.busId, busIds)),
    database
      .select({ tripId: seatLegs.tripId, seatId: seatLegs.seatId, fromSeq: seatLegs.fromSeq, toSeq: seatLegs.toSeq, kind: seatLegs.kind, expiresAt: seatLegs.expiresAt })
      .from(seatLegs)
      .where(inArray(seatLegs.tripId, tripIds)),
    database
      .select({ routeId: fares.routeId, fromSeq: fares.fromSeq, toSeq: fares.toSeq, seatClass: fares.seatClass, amountPaise: fares.amountPaise })
      .from(fares)
      .where(inArray(fares.routeId, routeIds)),
    database
      .select({
        id: surcharges.id,
        name: surcharges.name,
        percent: surcharges.percent,
        dateFrom: surcharges.dateFrom,
        dateTo: surcharges.dateTo,
        weekdays: surcharges.weekdays,
        routeId: surcharges.routeId,
        busId: surcharges.busId,
        isActive: surcharges.isActive,
      })
      .from(surcharges)
      // every listed trip boards on the asked date, so only rules that can cover that date matter
      .where(
        and(
          eq(surcharges.isActive, true),
          or(isNull(surcharges.dateTo), gte(surcharges.dateTo, q.istDate)),
          or(isNull(surcharges.dateFrom), lte(surcharges.dateFrom, q.istDate)),
        ),
      ),
    database
      .select({ busId: busPhotos.busId, path: busPhotos.path })
      .from(busPhotos)
      .where(inArray(busPhotos.busId, busIds))
      .orderBy(asc(busPhotos.sort), asc(busPhotos.id)),
  ]);

  const seatsOf = group(seatRows, (s) => s.busId);
  const legsOf = new Map<string, Leg[]>();
  for (const [key, list] of group(legRows, (l) => `${l.tripId}:${l.seatId}`)) {
    legsOf.set(key, list.map((l) => ({ fromSeq: l.fromSeq, toSeq: l.toSeq, kind: l.kind, expiresAt: l.expiresAt })));
  }
  const faresOf = group(fareRows as (FareRow & { routeId: number })[], (f) => f.routeId);
  const rules: Surcharge[] = ruleRows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
  const ruleName = new Map(ruleRows.map((r) => [r.id, r.name]));
  const coverOf = new Map<number, string>();
  for (const p of photoRows) if (!coverOf.has(p.busId)) coverOf.set(p.busId, p.path);

  const out: TripResult[] = tripRows.map((t) => {
    const part = partOf.get(t.routeId)!;
    const ask = { from: part.from.seq, to: part.to.seq };
    const free: FreeSeats = { ...NO_SEATS };
    const hasClass = new Set<SeatClass>();
    const freeClass = new Set<SeatClass>();
    for (const s of seatsOf.get(t.busId) ?? []) {
      if (s.isQuota) continue;
      const cls = seatClassOf(s);
      hasClass.add(cls);
      const state = seatState(legsOf.get(`${t.id}:${s.id}`) ?? [], ask, now).state;
      if (state === 'partly') free.partly++;
      if (state !== 'free') continue;
      free[cls]++;
      freeClass.add(cls);
      if (s.kind === 'sleeper' && !s.isDouble) free.singles++;
    }

    // the surcharge goes by the date the passenger boards (the shared helper the seat map uses too)
    const departAt = new Date(t.departAt.getTime() + part.from.minutesFromStart * MIN);
    const priced = [...(freeClass.size ? freeClass : hasClass)]
      .map((cls) => partFare({ rows: faresOf.get(t.routeId) ?? [], stops: part.stops, from: ask.from, to: ask.to, cls, rules, departAt: t.departAt, routeId: t.routeId, busId: t.busId }))
      .filter((p): p is NonNullable<typeof p> => p !== null);
    const cheapest = priced.reduce<(typeof priced)[number] | null>((a, b) => (a === null || b.amountPaise < a.amountPaise ? b : a), null);

    const durationMin = part.to.minutesFromStart - part.from.minutesFromStart;
    return {
      tripId: t.id,
      bus: {
        code: t.code,
        name: t.name,
        typeLine: busTypeLine({ isAc: Boolean(t.isAc), busType: t.busType as BusType, pattern: t.seatPattern as SeatPattern }),
        amenities: parseAmenities(t.amenities),
        coverPath: coverOf.get(t.busId) ?? null,
        isAc: Boolean(t.isAc),
        busType: t.busType as BusType,
      },
      fromSeq: ask.from,
      toSeq: ask.to,
      fromPoint: part.from.point,
      toPoint: part.to.point,
      departAt,
      arriveAt: new Date(departAt.getTime() + durationMin * MIN),
      durationMin,
      free,
      fareFrom: cheapest?.amountPaise ?? null,
      surchargePercent: cheapest?.percent ?? 0,
      surchargeName: cheapest?.ruleId != null ? (ruleName.get(cheapest.ruleId) ?? null) : null,
    };
  });

  return out.sort((a, b) => a.departAt.getTime() - b.departAt.getTime() || a.tripId - b.tripId);
}

function group<T, K>(list: T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of list) {
    const k = key(item);
    const bucket = out.get(k);
    if (bucket) bucket.push(item);
    else out.set(k, [item]);
  }
  return out;
}
