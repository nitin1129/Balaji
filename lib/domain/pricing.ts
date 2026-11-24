// What one seat class costs for one part of a trip, surcharge included. Shared by the search (the
// card's "from" price) and the seat map (the price on each seat), so the two can never disagree.
import { applySurcharge, fareFor, type FareRow, type SeatClass, type StopLite, type Surcharge } from '@/lib/domain/fares';
import { istDateKey } from '@/lib/format';

const MIN = 60_000;

/**
 * The India date a passenger boards: the trip's departure from its first stop plus the boarding
 * stop's minutes. A surcharge goes by this date, not the date the bus left its first stop.
 */
export function boardingDateKey(tripDepartAt: Date, boardingMinutes: number): string {
  return istDateKey(new Date(tripDepartAt.getTime() + boardingMinutes * MIN));
}

export type PartFareInput = {
  rows: FareRow[];
  stops: StopLite[];
  from: number;
  to: number;
  cls: SeatClass;
  rules: Surcharge[];
  /** The trip's departure from its first stop (UTC instant). */
  departAt: Date;
  routeId: number;
  busId: number;
};

/** The fare for one class between two stops with the boarding date's surcharge, or null when there is none. */
export function partFare(i: PartFareInput): { amountPaise: number; percent: number; ruleId: number | null } | null {
  const base = fareFor(i.rows, i.stops, i.from, i.to, i.cls);
  if (base === null) return null;
  const boarding = i.stops.find((s) => s.seq === i.from);
  const istDate = boardingDateKey(i.departAt, boarding?.minutesFromStart ?? 0);
  return applySurcharge(base, i.rules, { istDate, routeId: i.routeId, busId: i.busId });
}
