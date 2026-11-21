// Fares and surcharges. Money is whole paise throughout.
import type { Deck, SeatKind } from '@/lib/domain/layout';
import { weekdayBitOf } from '@/lib/domain/schedule';

export type SeatClass = 'seater' | 'sleeper_lower' | 'sleeper_upper';

/** Seats are priced as seater; berths by the deck they are on. */
export function seatClassOf(seat: { kind: SeatKind; deck: Deck }): SeatClass {
  if (seat.kind === 'seater') return 'seater';
  return seat.deck === 'upper' ? 'sleeper_upper' : 'sleeper_lower';
}

export type FareRow = { fromSeq: number; toSeq: number; seatClass: SeatClass; amountPaise: number };
export type StopLite = { seq: number; minutesFromStart: number };

const TEN_RUPEES = 1000;
const ONE_RUPEE = 100;

/**
 * Fare for one seat class between two stops. An exact row wins; otherwise the full-route
 * row is scaled by travel time and rounded to the nearest 10 rupees. Null when the trip is
 * empty or backwards, a stop is unknown, or there is no full-route row to scale from.
 */
export function fareFor(
  rows: FareRow[],
  stops: StopLite[],
  from: number,
  to: number,
  cls: SeatClass,
): number | null {
  if (from >= to) return null;
  const fromStop = stops.find((s) => s.seq === from);
  const toStop = stops.find((s) => s.seq === to);
  if (!fromStop || !toStop) return null;

  const exact = rows.find((r) => r.fromSeq === from && r.toSeq === to && r.seatClass === cls);
  if (exact) return exact.amountPaise;

  if (stops.length < 2) return null;
  const first = stops.reduce((a, b) => (b.seq < a.seq ? b : a));
  const last = stops.reduce((a, b) => (b.seq > a.seq ? b : a));
  const full = rows.find((r) => r.fromSeq === first.seq && r.toSeq === last.seq && r.seatClass === cls);
  if (!full) return null;

  const total = last.minutesFromStart - first.minutesFromStart;
  const part = toStop.minutesFromStart - fromStop.minutesFromStart;
  if (total <= 0 || part <= 0) return null;

  return Math.round((full.amountPaise * part) / total / TEN_RUPEES) * TEN_RUPEES;
}

export type Surcharge = {
  id: number;
  percent: number;
  dateFrom: string | null;
  dateTo: string | null;
  weekdays: number | null;
  routeId: number | null;
  busId: number | null;
  isActive: boolean;
};

function applies(rule: Surcharge, ctx: { istDate: string; routeId: number; busId: number }): boolean {
  if (!rule.isActive) return false;
  if (rule.dateFrom !== null && ctx.istDate < rule.dateFrom) return false;
  if (rule.dateTo !== null && ctx.istDate > rule.dateTo) return false;
  if (rule.weekdays !== null && !(rule.weekdays & weekdayBitOf(ctx.istDate))) return false;
  if (rule.routeId !== null && rule.routeId !== ctx.routeId) return false;
  if (rule.busId !== null && rule.busId !== ctx.busId) return false;
  return true;
}

/**
 * Adds the single highest applicable surcharge percent (rules are never stacked), rounded
 * to the nearest rupee. When two rules share the top percent the lowest id is reported.
 */
export function applySurcharge(
  basePaise: number,
  rules: Surcharge[],
  ctx: { istDate: string; routeId: number; busId: number },
): { amountPaise: number; percent: number; ruleId: number | null } {
  let best: Surcharge | null = null;
  for (const rule of rules) {
    if (!applies(rule, ctx)) continue;
    if (best === null || rule.percent > best.percent || (rule.percent === best.percent && rule.id < best.id)) {
      best = rule;
    }
  }
  if (best === null || best.percent <= 0) return { amountPaise: basePaise, percent: 0, ruleId: null };
  const amountPaise = Math.round((basePaise * (100 + best.percent)) / 100 / ONE_RUPEE) * ONE_RUPEE;
  return { amountPaise, percent: best.percent, ruleId: best.id };
}
