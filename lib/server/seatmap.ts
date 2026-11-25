import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, busPhotos, fares, routes, seatLegs, seats, stops, surcharges, trips } from '@/lib/db/schema';
import { seatClassOf, type FareRow, type SeatClass, type Surcharge } from '@/lib/domain/fares';
import { busTypeLine, deckSizes, type BusType, type Deck, type DeckSizes, type SeatKind, type SeatPattern } from '@/lib/domain/layout';
import { boardingDateKey, partFare } from '@/lib/domain/pricing';
import { seatState, type Leg } from '@/lib/domain/segments';
import { parseAmenities } from '@/lib/server/buses';

/* The public seat map of one trip, for the part of the route a customer asked about (from one stop to
   a later one). Public: no login, nothing written. A fixed handful of queries, however many seats.

   Seat states for that part: free; booked; held (a live hold or a request waiting for the conductor);
   partly free (free for some of the part, with the cities it is free between: the conductor decides);
   quota (kept for the conductor's roadside passengers, never offered to a customer).

   Fares: free and partly free seats carry their class's fare for the whole asked part, with the
   surcharge of the India date the passenger boards (the same helper the search uses, so the cheapest
   free seat here is the search card's "from" price). Booked, held and quota seats carry none.

   A trip that cannot be shown throws a TripMapError with a sentence a customer can read. */

export class TripMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TripMapError';
  }
}

export type TripSeatState = 'free' | 'booked' | 'held' | 'partly' | 'quota';

export type TripSeat = {
  id: number;
  label: string;
  kind: SeatKind;
  deck: Deck;
  row: number;
  col: number;
  isDouble: boolean;
  seatClass: SeatClass;
  state: TripSeatState;
  /** Partly free only: the city it is free from and the city it is free to, within the asked part. */
  freeFromCity?: string;
  freeToCity?: string;
  /** The same, as stop positions (a city can have two stops). */
  freeFromSeq?: number;
  freeToSeq?: number;
  /** Paise, surcharge included, for the whole asked part; null for seats that cannot be asked for. */
  farePaise: number | null;
};

export type TripStop = { seq: number; city: string; point: string; minutesFromStart: number; /** When the bus is there (UTC instant). */ at: Date };

export type TripSeatMap = {
  trip: {
    id: number;
    routeId: number;
    routeName: string;
    /** Leaving the first stop of the route (UTC instant). */
    departAt: Date;
    fromSeq: number;
    toSeq: number;
    /** At the customer's boarding and drop stops. */
    boardAt: Date;
    dropAt: Date;
    durationMin: number;
    /** The surcharge on this part's fares (0 and null when none). */
    surchargePercent: number;
    surchargeName: string | null;
    /** The surcharge rule applied (null when none), for an enquiry's price snapshot. */
    surchargeRuleId: number | null;
  };
  bus: {
    id: number;
    code: string;
    name: string;
    typeLine: string;
    amenities: string[];
    isAc: boolean;
    busType: BusType;
    /** Upload paths, in the order staff set. */
    photos: string[];
    decks: DeckSizes;
  };
  stops: TripStop[];
  seats: TripSeat[];
};

const MIN = 60_000;

export async function getTripSeatMap(
  tripId: number,
  fromSeq: number,
  toSeq: number,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<TripSeatMap> {
  if (!Number.isInteger(tripId) || tripId <= 0) throw new TripMapError('We could not find this bus. It may have been taken off the list.');
  if (!Number.isInteger(fromSeq) || !Number.isInteger(toSeq)) throw new TripMapError('Pick where you board and where you get off.');
  if (fromSeq >= toSeq) throw new TripMapError('Your boarding point has to come before your drop point.');

  // 1. the trip, its bus and route
  const [t] = await database
    .select({
      id: trips.id,
      routeId: trips.routeId,
      departAt: trips.departAt,
      status: trips.status,
      busId: buses.id,
      code: buses.code,
      name: buses.name,
      amenities: buses.amenities,
      isAc: buses.isAc,
      isActive: buses.isActive,
      busType: buses.busType,
      seatPattern: buses.seatPattern,
      routeName: routes.name,
      // the boarding stop's minutes, so the surcharge rules can be bounded by the boarding date below
      boardMinutes: stops.minutesFromStart,
    })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(stops, and(eq(stops.routeId, trips.routeId), eq(stops.seq, fromSeq)))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!t) throw new TripMapError('We could not find this bus. It may have been taken off the list.');
  if (t.status === 'cancelled') throw new TripMapError('This trip has been cancelled.');
  if (t.status === 'departed') throw new TripMapError('This bus has already left.');
  if (!t.isActive) throw new TripMapError('This bus is not running. Please pick another bus.');
  if (t.boardMinutes === null) throw new TripMapError("Those stops are not on this bus's route.");
  // the India date the passenger boards: the surcharge goes by it (as in search)
  const boardDate = boardingDateKey(t.departAt, t.boardMinutes);

  // 2. everything else, at once
  const [stopRows, seatRows, legRows, fareRows, ruleRows, photoRows] = await Promise.all([
    database
      .select({ seq: stops.seq, city: stops.city, point: stops.point, minutesFromStart: stops.minutesFromStart })
      .from(stops)
      .where(eq(stops.routeId, t.routeId))
      .orderBy(asc(stops.seq)),
    database
      .select({ id: seats.id, label: seats.label, kind: seats.kind, deck: seats.deck, row: seats.row, col: seats.col, isQuota: seats.isQuota, isDouble: seats.isDouble })
      .from(seats)
      .where(eq(seats.busId, t.busId))
      .orderBy(asc(seats.deck), asc(seats.row), asc(seats.col)),
    database
      .select({ seatId: seatLegs.seatId, fromSeq: seatLegs.fromSeq, toSeq: seatLegs.toSeq, kind: seatLegs.kind, expiresAt: seatLegs.expiresAt })
      .from(seatLegs)
      .where(eq(seatLegs.tripId, t.id)),
    database
      .select({ fromSeq: fares.fromSeq, toSeq: fares.toSeq, seatClass: fares.seatClass, amountPaise: fares.amountPaise })
      .from(fares)
      .where(eq(fares.routeId, t.routeId)),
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
      // only rules that can cover the boarding date (the same bound the search uses)
      .where(
        and(
          eq(surcharges.isActive, true),
          or(isNull(surcharges.dateTo), gte(surcharges.dateTo, boardDate)),
          or(isNull(surcharges.dateFrom), lte(surcharges.dateFrom, boardDate)),
        ),
      ),
    database
      .select({ path: busPhotos.path })
      .from(busPhotos)
      .where(eq(busPhotos.busId, t.busId))
      .orderBy(asc(busPhotos.sort), asc(busPhotos.id)),
  ]);

  const from = stopRows.find((s) => s.seq === fromSeq);
  const to = stopRows.find((s) => s.seq === toSeq);
  if (!from || !to) throw new TripMapError('Those stops are not on this bus\'s route.');
  const boardAt = new Date(t.departAt.getTime() + from.minutesFromStart * MIN);
  if (boardAt.getTime() <= now.getTime()) throw new TripMapError(`This bus has already left ${from.city}.`);

  const rules: Surcharge[] = ruleRows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
  const ruleName = new Map(ruleRows.map((r) => [r.id, r.name]));

  const legsOf = new Map<number, Leg[]>();
  for (const l of legRows) {
    const list = legsOf.get(l.seatId) ?? [];
    list.push({ fromSeq: l.fromSeq, toSeq: l.toSeq, kind: l.kind, expiresAt: l.expiresAt });
    legsOf.set(l.seatId, list);
  }

  // one price per class for this part
  const priceOf = new Map<SeatClass, ReturnType<typeof partFare>>();
  const price = (cls: SeatClass) => {
    if (!priceOf.has(cls)) {
      priceOf.set(cls, partFare({ rows: fareRows as FareRow[], stops: stopRows, from: fromSeq, to: toSeq, cls, rules, departAt: t.departAt, routeId: t.routeId, busId: t.busId }));
    }
    return priceOf.get(cls)!;
  };
  const cityAt = new Map(stopRows.map((s) => [s.seq, s.city]));
  const ask = { from: fromSeq, to: toSeq };

  const seatList: TripSeat[] = seatRows.map((s) => {
    const seatClass = seatClassOf(s);
    const base = { id: s.id, label: s.label, kind: s.kind, deck: s.deck, row: s.row, col: s.col, isDouble: Boolean(s.isDouble), seatClass };
    if (s.isQuota) return { ...base, state: 'quota', farePaise: null };
    const st = seatState(legsOf.get(s.id) ?? [], ask, now);
    if (st.state === 'booked' || st.state === 'held') return { ...base, state: st.state, farePaise: null };
    const farePaise = price(seatClass)?.amountPaise ?? null;
    if (st.state === 'partly') {
      return { ...base, state: 'partly', freeFromCity: cityAt.get(st.freeFrom!), freeToCity: cityAt.get(st.freeTo!), freeFromSeq: st.freeFrom, freeToSeq: st.freeTo, farePaise };
    }
    return { ...base, state: 'free', farePaise };
  });

  // the surcharge this part carries (a rule never depends on the class, so any priced class tells)
  const applied = seatList.map((s) => price(s.seatClass)).find((p) => p !== null) ?? null;

  return {
    trip: {
      id: t.id,
      routeId: t.routeId,
      routeName: t.routeName,
      departAt: t.departAt,
      fromSeq,
      toSeq,
      boardAt,
      dropAt: new Date(t.departAt.getTime() + to.minutesFromStart * MIN),
      durationMin: to.minutesFromStart - from.minutesFromStart,
      surchargePercent: applied?.percent ?? 0,
      surchargeName: applied?.ruleId != null ? (ruleName.get(applied.ruleId) ?? null) : null,
      surchargeRuleId: applied?.ruleId ?? null,
    },
    bus: {
      id: t.busId,
      code: t.code,
      name: t.name,
      typeLine: busTypeLine({ isAc: Boolean(t.isAc), busType: t.busType as BusType, pattern: t.seatPattern as SeatPattern }),
      amenities: parseAmenities(t.amenities),
      isAc: Boolean(t.isAc),
      busType: t.busType as BusType,
      photos: photoRows.map((p) => p.path),
      decks: deckSizes(seatRows),
    },
    stops: stopRows.map((s) => ({ ...s, at: new Date(t.departAt.getTime() + s.minutesFromStart * MIN) })),
    seats: seatList,
  };
}
