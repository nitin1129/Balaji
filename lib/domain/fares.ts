// Fares and surcharges. Money is whole paise throughout.
import type { Deck, SeatKind } from '@/lib/domain/layout';
import { weekdayBitOf } from '@/lib/domain/schedule';

export type SeatClass = 'seater' | 'sleeper_lower' | 'sleeper_upper';

/** Every seat class, in the order fares are shown. */
export const SEAT_CLASSES: readonly SeatClass[] = ['seater', 'sleeper_lower', 'sleeper_upper'];

export const SEAT_CLASS_LABEL: Record<SeatClass, string> = {
  seater: 'Seater',
  sleeper_lower: 'Lower berth',
  sleeper_upper: 'Upper berth',
};

/** The least any part of a route may cost: ₹10. */
export const MIN_FARE_PAISE = 1000;

/** Seats are priced as seater; berths by the deck they are on. */
export function seatClassOf(seat: { kind: SeatKind; deck: Deck }): SeatClass {
  if (seat.kind === 'seater') return 'seater';
  return seat.deck === 'upper' ? 'sleeper_upper' : 'sleeper_lower';
}

export type FareRow = { fromSeq: number; toSeq: number; seatClass: SeatClass; amountPaise: number };
export type StopLite = { seq: number; minutesFromStart: number };

const TEN_RUPEES = 1000;
const ONE_RUPEE = 100;

/** "1-3-seater": how a fare cell is named in grids and messages. */
export const fareKey = (fromSeq: number, toSeq: number, cls: SeatClass) => `${fromSeq}-${toSeq}-${cls}`;

/**
 * Fare for one seat class between two stops. An exact row wins; otherwise the full-route
 * row is scaled by travel time and rounded to the nearest 10 rupees, never below 10 rupees
 * (a two-minute hop still costs something). Null when the trip is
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

  return Math.max(MIN_FARE_PAISE, Math.round((full.amountPaise * part) / total / TEN_RUPEES) * TEN_RUPEES);
}

/**
 * "Fill the rest" on the fares grid: every pair of stops (from before to) in every class that has
 * a full-route fare gets the proportional default from fareFor (by minutes, to the nearest ₹10,
 * at least ₹10). Typed cells are never changed, and are all kept, including in classes with no
 * full-route fare. Sorted by from, to, then class.
 */
export function fillRest(stops: StopLite[], typed: FareRow[]): FareRow[] {
  const byKey = new Map(typed.map((r) => [fareKey(r.fromSeq, r.toSeq, r.seatClass), r]));
  const ordered = [...stops].sort((a, b) => a.seq - b.seq);
  if (ordered.length >= 2) {
    const first = ordered[0].seq;
    const last = ordered[ordered.length - 1].seq;
    const classes = SEAT_CLASSES.filter((cls) => byKey.has(fareKey(first, last, cls)));
    for (const [i, from] of ordered.entries()) {
      for (const to of ordered.slice(i + 1)) {
        for (const cls of classes) {
          const key = fareKey(from.seq, to.seq, cls);
          if (byKey.has(key)) continue;
          const amountPaise = fareFor(typed, ordered, from.seq, to.seq, cls);
          if (amountPaise !== null) byKey.set(key, { fromSeq: from.seq, toSeq: to.seq, seatClass: cls, amountPaise });
        }
      }
    }
  }
  const rank = (c: SeatClass) => SEAT_CLASSES.indexOf(c);
  return [...byKey.values()].sort((a, b) => a.fromSeq - b.fromSeq || a.toSeq - b.toSeq || rank(a.seatClass) - rank(b.seatClass));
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

/* ---------- saying a surcharge in words ---------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Monday first, as people read a week; bit is the schedule's Sun=1 ... Sat=64. */
const WEEK = [
  { bit: 2, name: 'Monday' },
  { bit: 4, name: 'Tuesday' },
  { bit: 8, name: 'Wednesday' },
  { bit: 16, name: 'Thursday' },
  { bit: 32, name: 'Friday' },
  { bit: 64, name: 'Saturday' },
  { bit: 1, name: 'Sunday' },
];
export const EVERY_DAY = 127;

const parts = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
};

/** "13 Jan 2027"; the year (and month) are left off the first date when the second says them. */
function dateRange(from: string, to: string): string {
  const a = parts(from);
  const b = parts(to);
  const end = `${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (from === to) return end;
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} to ${end}`;
  if (a.m !== b.m) return `${a.d} ${MONTHS[a.m - 1]} to ${end}`;
  return `${a.d} to ${end}`;
}

const oneDate = (key: string) => dateRange(key, key);

const listed = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** "Saturday and Sunday", "Monday to Friday" (a run of three or more days in a row is a span). */
function weekdayWords(mask: number): string {
  const on = WEEK.map((w) => (mask & w.bit) !== 0);
  const groups: string[] = [];
  for (let i = 0; i < WEEK.length; ) {
    if (!on[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < WEEK.length && on[j + 1]) j++;
    if (j - i >= 2) groups.push(`${WEEK[i].name} to ${WEEK[j].name}`);
    else for (let k = i; k <= j; k++) groups.push(WEEK[k].name);
    i = j + 1;
  }
  return listed(groups);
}

export type SurchargeWords = {
  percent: number;
  dateFrom: string | null;
  dateTo: string | null;
  weekdays: number | null;
  routeName?: string | null;
  busCode?: string | null;
};

/**
 * A surcharge as one plain sentence, for its list and the live line under its form:
 * "+20% on 13 to 16 Jan 2027", "+10% every Saturday and Sunday on Chennai to Madurai".
 */
export function describeSurcharge(rule: SurchargeWords): string {
  const mask = rule.weekdays ?? 0;
  const days = mask & EVERY_DAY;
  const hasDays = days !== 0 && days !== EVERY_DAY;
  let when = '';
  if (rule.dateFrom && rule.dateTo) {
    const range = dateRange(rule.dateFrom, rule.dateTo);
    when = hasDays && rule.dateFrom !== rule.dateTo ? `from ${range}` : `on ${range}`;
  } else if (rule.dateFrom) when = `from ${oneDate(rule.dateFrom)}`;
  else if (rule.dateTo) when = `until ${oneDate(rule.dateTo)}`;

  const out = [`+${rule.percent}%`];
  if (hasDays) out.push(`every ${weekdayWords(days)}`);
  else if (!when) out.push('every day');
  if (when) out.push(when);

  const route = rule.routeName?.trim();
  const bus = rule.busCode?.trim();
  if (route && bus) out.push(`on ${route}, ${bus} only`);
  else if (route) out.push(`on ${route}`);
  else if (bus) out.push(`on ${bus}`);
  return out.join(' ');
}
