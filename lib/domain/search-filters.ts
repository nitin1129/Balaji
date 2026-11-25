// The bus list's filters and sort, run in the browser over the trips one search found. Pure: no
// database, no React. Times are put in India time bands whatever the device's own zone is.
import type { BusType } from '@/lib/domain/layout';

export type Band = 'night' | 'morning' | 'afternoon' | 'evening';
export type AcOption = 'ac' | 'nonac';
export type SeatOption = 'sleeper' | 'seater';
export type SortKey = 'earliest' | 'cheapest' | 'seats' | 'fastest';

export type Filters = {
  ac: AcOption[];
  seat: SeatOption[];
  time: Band[];
  /** Paise; null for no cap. */
  maxFare: number | null;
  boarding: string[];
  drop: string[];
  /** Only buses with a free single berth. */
  singles: boolean;
  /** Only buses with any free seat. */
  available: boolean;
};

/** What a listed trip needs for filtering and sorting (a TripResult has all of it). */
export type Listed = {
  departAt: Date;
  durationMin: number;
  fareFrom: number | null;
  fromPoint: string;
  toPoint: string;
  free: { seater: number; sleeper_lower: number; sleeper_upper: number; singles: number };
  bus: { isAc: boolean; busType: BusType };
};

export const EMPTY_FILTERS: Filters = { ac: [], seat: [], time: [], maxFare: null, boarding: [], drop: [], singles: false, available: false };

export const BANDS: readonly { key: Band; label: string; hint: string }[] = [
  { key: 'night', label: 'Before 6 AM', hint: 'Night' },
  { key: 'morning', label: '6 AM to 12 PM', hint: 'Morning' },
  { key: 'afternoon', label: '12 PM to 6 PM', hint: 'Afternoon' },
  { key: 'evening', label: 'After 6 PM', hint: 'Evening' },
];

export const SORTS: readonly { key: SortKey; label: string }[] = [
  { key: 'earliest', label: 'Earliest' },
  { key: 'cheapest', label: 'Cheapest' },
  { key: 'seats', label: 'Most seats' },
  { key: 'fastest', label: 'Fastest' },
];

const IST_OFFSET_MS = 330 * 60_000;
const HOUR_MS = 3_600_000;

/** The India hour (0 to 23) of an instant. */
export function istHour(d: Date): number {
  return Math.floor((d.getTime() + IST_OFFSET_MS) / HOUR_MS) % 24;
}

export function bandOf(d: Date): Band {
  const h = istHour(d);
  if (h < 6) return 'night';
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}

export function seatsLeft(t: Pick<Listed, 'free'>): number {
  return t.free.seater + t.free.sleeper_lower + t.free.sleeper_upper;
}

// Sleeper and Seater go by what is free for this part, not by the bus type: a seater + sleeper bus
// whose berths are all sold is no use to someone who wants to lie down.
const hasSleepers = (t: Listed) => t.free.sleeper_lower + t.free.sleeper_upper > 0;
const hasSeaters = (t: Listed) => t.free.seater > 0;

type Group = keyof Filters;

/** Does a trip pass every filter, leaving one group out (for that group's own counts)? */
function passes(t: Listed, f: Filters, skip?: Group): boolean {
  if (skip !== 'ac' && f.ac.length && !f.ac.includes(t.bus.isAc ? 'ac' : 'nonac')) return false;
  if (skip !== 'seat' && f.seat.length && !((f.seat.includes('sleeper') && hasSleepers(t)) || (f.seat.includes('seater') && hasSeaters(t)))) return false;
  if (skip !== 'time' && f.time.length && !f.time.includes(bandOf(t.departAt))) return false;
  if (skip !== 'maxFare' && f.maxFare !== null && (t.fareFrom === null || t.fareFrom > f.maxFare)) return false;
  if (skip !== 'boarding' && f.boarding.length && !f.boarding.includes(t.fromPoint)) return false;
  if (skip !== 'drop' && f.drop.length && !f.drop.includes(t.toPoint)) return false;
  if (skip !== 'singles' && f.singles && t.free.singles === 0) return false;
  if (skip !== 'available' && f.available && seatsLeft(t) === 0) return false;
  return true;
}

export function applyFilters<T extends Listed>(list: T[], f: Filters): T[] {
  return list.filter((t) => passes(t, f));
}

export type FacetCounts = {
  ac: Record<AcOption, number>;
  seat: Record<SeatOption, number>;
  time: Record<Band, number>;
  boarding: { value: string; n: number }[];
  drop: { value: string; n: number }[];
  singles: number;
  available: number;
};

function pointCounts(list: Listed[], f: Filters, group: 'boarding' | 'drop', pick: (t: Listed) => string) {
  const names = [...new Set(list.map(pick))].sort((a, b) => a.localeCompare(b, 'en-IN'));
  const rest = list.filter((t) => passes(t, f, group));
  return names.map((value) => ({ value, n: rest.filter((t) => pick(t) === value).length }));
}

/**
 * How many buses each option would show: counted against every OTHER group, so ticking "AC" still
 * says how many Non-AC buses there are.
 */
export function facetCounts(list: Listed[], f: Filters): FacetCounts {
  const without = (g: Group) => list.filter((t) => passes(t, f, g));
  const ac = without('ac');
  const seat = without('seat');
  const time = without('time');
  return {
    ac: { ac: ac.filter((t) => t.bus.isAc).length, nonac: ac.filter((t) => !t.bus.isAc).length },
    seat: { sleeper: seat.filter(hasSleepers).length, seater: seat.filter(hasSeaters).length },
    time: Object.fromEntries(BANDS.map((b) => [b.key, time.filter((t) => bandOf(t.departAt) === b.key).length])) as Record<Band, number>,
    boarding: pointCounts(list, f, 'boarding', (t) => t.fromPoint),
    drop: pointCounts(list, f, 'drop', (t) => t.toPoint),
    singles: without('singles').filter((t) => t.free.singles > 0).length,
    available: without('available').filter((t) => seatsLeft(t) > 0).length,
  };
}

/** A sorted copy; ties go to the earlier bus. A bus with no fare yet sorts last on price. */
export function sortTrips<T extends Listed>(list: T[], key: SortKey): T[] {
  const early = (a: T, b: T) => a.departAt.getTime() - b.departAt.getTime();
  const by: Record<SortKey, (a: T, b: T) => number> = {
    earliest: early,
    cheapest: (a, b) => (a.fareFrom ?? Infinity) - (b.fareFrom ?? Infinity) || early(a, b),
    seats: (a, b) => seatsLeft(b) - seatsLeft(a) || early(a, b),
    fastest: (a, b) => a.durationMin - b.durationMin || early(a, b),
  };
  return [...list].sort(by[key]);
}

/** How many filters are on: each ticked option, the price cap and each switch count one. */
export function activeCount(f: Filters): number {
  return f.ac.length + f.seat.length + f.time.length + f.boarding.length + f.drop.length + (f.maxFare !== null ? 1 : 0) + (f.singles ? 1 : 0) + (f.available ? 1 : 0);
}

/* ---------- the price slider ---------- */

/** The slider moves in whole ₹10 steps. */
export const PRICE_STEP = 1000;

export type PriceSlider = { min: number; max: number; top: number };

/**
 * The price slider for a list's "from" fares: from the cheapest to the dearest, with its top snapped
 * up to a whole ₹10 step from the bottom so the far right is always reachable (and means any price).
 * Null with fewer than two different prices.
 */
export function priceSlider(prices: (number | null)[]): PriceSlider | null {
  const known = prices.filter((p): p is number => p !== null);
  if (known.length === 0) return null;
  const min = Math.min(...known);
  const max = Math.max(...known);
  if (max <= min) return null;
  return { min, max, top: min + Math.ceil((max - min) / PRICE_STEP) * PRICE_STEP };
}

/** A slider position as a price cap: at or past the dearest bus is no cap at all. */
export function capFromSlider(value: number, range: PriceSlider): number | null {
  return value >= range.max ? null : value;
}

/**
 * Where the thumb sits for a cap: on the slider's own step at or above it (a shared ?max= need not be on
 * a step, and the thumb must never show less than the cap), within the slider's ends. No cap: the far right.
 */
export function sliderValueOf(cap: number | null, range: PriceSlider): number {
  if (cap === null) return range.top;
  const up = range.min + Math.ceil((cap - range.min) / PRICE_STEP) * PRICE_STEP;
  return Math.min(Math.max(up, range.min), range.top);
}

/* ---------- in the address, so a filtered list can be shared ---------- */

const only = <T extends string>(values: string[], allowed: readonly T[]) => [...new Set(values.filter((v): v is T => (allowed as readonly string[]).includes(v)))];
const AC: readonly AcOption[] = ['ac', 'nonac'];
const SEAT: readonly SeatOption[] = ['sleeper', 'seater'];
const BAND_KEYS = BANDS.map((b) => b.key);
const SORT_KEYS = SORTS.map((s) => s.key);

type ParamsLike = { getAll(name: string): string[]; get(name: string): string | null };

export function filtersFromParams(p: ParamsLike): { filters: Filters; sort: SortKey } {
  const max = Number(p.get('max'));
  const points = (name: string) => [...new Set(p.getAll(name).map((v) => v.trim()).filter((v) => v && v.length <= 191))].slice(0, 40);
  const sort = p.get('sort');
  return {
    filters: {
      ac: only(p.getAll('ac'), AC),
      seat: only(p.getAll('seat'), SEAT),
      time: only(p.getAll('time'), BAND_KEYS),
      maxFare: Number.isSafeInteger(max) && max > 0 ? max : null,
      boarding: points('bp'),
      drop: points('dp'),
      singles: p.get('single') === '1',
      available: p.get('avail') === '1',
    },
    sort: SORT_KEYS.includes(sort as SortKey) ? (sort as SortKey) : 'earliest',
  };
}

/** The filters and sort as search params (empty ones left out); the caller adds from, to and date. */
export function filtersToParams(f: Filters, sort: SortKey): URLSearchParams {
  const p = new URLSearchParams();
  for (const v of f.ac) p.append('ac', v);
  for (const v of f.seat) p.append('seat', v);
  for (const v of f.time) p.append('time', v);
  if (f.maxFare !== null) p.set('max', String(f.maxFare));
  for (const v of f.boarding) p.append('bp', v);
  for (const v of f.drop) p.append('dp', v);
  if (f.singles) p.set('single', '1');
  if (f.available) p.set('avail', '1');
  if (sort !== 'earliest') p.set('sort', sort);
  return p;
}

/**
 * The filters and sort of a search's address, without its cities and date: carried over when the date
 * (or the search) changes. Boarding and drop points only mean something for the same two cities.
 */
export function carryParams(search: string, opts: { points?: boolean } = {}): URLSearchParams {
  const { filters, sort } = filtersFromParams(new URLSearchParams(search));
  return filtersToParams(opts.points === false ? { ...filters, boarding: [], drop: [] } : filters, sort);
}
