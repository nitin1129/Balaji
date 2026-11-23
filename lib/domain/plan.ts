/* A bus's day, as the owner plans it: one trip after another, each starting where the last one
   ended (Chennai to Vellore, then Vellore to Trichy). Nothing here refuses anything: a trip from
   another city, or too short a turnaround, is a warning the planner and the trip forms show. No
   database here; India time throughout (UTC+5:30, no daylight saving). */

import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { addDays } from '@/lib/domain/documents';
import { tidyCity } from '@/lib/domain/routes';

/** How long a bus needs between arriving and leaving again, unless told otherwise. */
export const MIN_TURNAROUND_MIN = 30;

export type PlanLeg = {
  id: number;
  fromCity: string;
  toCity: string;
  departAt: Date;
  arriveAt: Date;
  status: 'scheduled' | 'cancelled' | 'departed';
};

export type ContinuityProblem = {
  /** elsewhere: it leaves from another city than where the bus ended up; turnaround: too little time between. */
  kind: 'elsewhere' | 'turnaround';
  /** The trip with the problem, and the trip just before it. */
  tripId: number;
  afterTripId: number;
  /** Minutes between arriving and leaving again. */
  gapMin: number;
  message: string;
};

/** One city however it was typed: "vellore " and "VELLORE" are Vellore (the routes' own tidying). */
const sameCity = (a: string, b: string) => tidyCity(a) === tidyCity(b);

/** "8:00 AM on Tue, 3 Mar", or just "8:00 AM" when it is the same India day as `sameDayAs`. */
const timeOn = (at: Date, sameDayAs?: Date) =>
  sameDayAs && istDateKey(at) === istDateKey(sameDayAs) ? formatIstTime(at) : `${formatIstTime(at)} on ${formatIstDate(at)}`;

/**
 * Each trip against the one just before it (cancelled trips don't count): a trip leaving from a
 * city other than where the bus ended up ("Ends in Vellore at 10:00 AM on Mon, 2 Mar; next trip
 * leaves Chennai at 1:00 PM"),
 * or leaving sooner than `minTurnaroundMin` after it arrived. One problem per trip, the city first.
 */
export function continuityProblems<T extends PlanLeg>(plan: T[], minTurnaroundMin = MIN_TURNAROUND_MIN): ContinuityProblem[] {
  const live = plan.filter((t) => t.status !== 'cancelled').sort((a, b) => a.departAt.getTime() - b.departAt.getTime() || a.id - b.id);
  const out: ContinuityProblem[] = [];
  for (let i = 1; i < live.length; i++) {
    const before = live[i - 1];
    const t = live[i];
    const gapMin = Math.round((t.departAt.getTime() - before.arriveAt.getTime()) / 60_000);
    if (!sameCity(before.toCity, t.fromCity)) {
      out.push({
        kind: 'elsewhere',
        tripId: t.id,
        afterTripId: before.id,
        gapMin,
        message: `Ends in ${before.toCity} at ${timeOn(before.arriveAt)}; next trip leaves ${t.fromCity} at ${timeOn(t.departAt, before.arriveAt)}`,
      });
    } else if (gapMin < minTurnaroundMin) {
      out.push({
        kind: 'turnaround',
        tripId: t.id,
        afterTripId: before.id,
        gapMin,
        message: `Only ${Math.max(0, gapMin)} min in ${before.toCity} between arriving at ${timeOn(before.arriveAt, t.departAt)} and leaving at ${timeOn(t.departAt)}`,
      });
    }
  }
  return out;
}

const FIVE_MIN = 5 * 60_000;

/** The first sensible departure after arriving: the turnaround later, rounded up to 5 minutes, as an India day and time. */
export function nextDeparture(arriveAt: Date, minTurnaroundMin = MIN_TURNAROUND_MIN): { istDate: string; departTime: string } {
  const at = new Date(Math.ceil((arriveAt.getTime() + minTurnaroundMin * 60_000) / FIVE_MIN) * FIVE_MIN);
  return { istDate: istDateKey(at), departTime: istClock(at) };
}

/** "07:05": an instant's India wall time, 24-hour, as the time inputs take it. */
export function istClock(at: Date): string {
  const mins = istMinutes(at);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

/** Minutes past India midnight of an instant (0 to 1439). */
export function istMinutes(at: Date): number {
  return (((Math.floor((at.getTime() + 330 * 60_000) / 60_000)) % 1440) + 1440) % 1440;
}

/** The Monday of the week a YYYY-MM-DD day is in: the planner's weeks run Monday to Sunday. */
export function mondayOf(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // Sun 0 ... Sat 6
  return addDays(dateKey, -((weekday + 6) % 7));
}

/**
 * A fare between two stops of a route of `stops` stops, on the same route the other way round
 * (its return): stop a to b becomes (n-1-b) to (n-1-a), so the earlier stop still comes first.
 */
export function mirrorFarePair(pair: { fromSeq: number; toSeq: number }, stops: number): { fromSeq: number; toSeq: number } {
  return { fromSeq: stops - 1 - pair.toSeq, toSeq: stops - 1 - pair.fromSeq };
}

/** A route's stops the other way round: the last stop first at 0, each at (journey minus its old minutes). */
export function reverseStops<S extends { minutesFromStart: number }>(stops: S[]): S[] {
  const total = stops.length ? stops[stops.length - 1].minutesFromStart : 0;
  return [...stops].reverse().map((s) => ({ ...s, minutesFromStart: total - s.minutesFromStart }));
}

export type DaySegment<T> = {
  trip: T;
  /** Minutes past India midnight where the bar starts and ends on this day (0 to 1440). */
  startMin: number;
  endMin: number;
  /** It began the day before, or runs on past midnight. */
  fromYesterday: boolean;
  intoTomorrow: boolean;
};

/** The part of each trip that falls on one India day (a night trip shows on both days), for the planner's timeline. */
export function daySegments<T extends { departAt: Date; arriveAt: Date }>(trips: T[], dayKey: string): DaySegment<T>[] {
  const [y, m, d] = dayKey.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d) - 330 * 60_000;
  const end = start + 1440 * 60_000;
  return trips
    .filter((t) => t.departAt.getTime() < end && Math.max(t.arriveAt.getTime(), t.departAt.getTime() + 60_000) > start)
    .map((t) => {
      const a = Math.max(t.departAt.getTime(), start);
      const b = Math.min(Math.max(t.arriveAt.getTime(), t.departAt.getTime() + 60_000), end);
      return {
        trip: t,
        startMin: Math.round((a - start) / 60_000),
        endMin: Math.round((b - start) / 60_000),
        fromYesterday: t.departAt.getTime() < start,
        intoTomorrow: t.arriveAt.getTime() > end,
      };
    });
}
