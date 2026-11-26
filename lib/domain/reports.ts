import { istDateKey } from '../format';
import { addDays } from './documents';

/* Report ranges: India calendar days, both ends included, at most 366 days. Pure rules only. */

export type Range = { from: string; to: string };
export const PRESETS = ['today', 'yesterday', '7d', '30d', 'month', 'last-month'] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABEL: Record<Preset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  month: 'This month',
  'last-month': 'Last month',
};
export const MAX_RANGE_DAYS = 366;

export const REPORT_TABS = ['takings', 'occupancy', 'channels', 'agents', 'team', 'cancellations'] as const;
export type ReportTab = (typeof REPORT_TABS)[number];
export const TAB_LABEL: Record<ReportTab, string> = {
  takings: 'Takings',
  occupancy: 'Occupancy',
  channels: 'Channels',
  agents: 'Agents',
  team: 'Team',
  cancellations: 'Cancellations',
};

const KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** A real calendar day written "YYYY-MM-DD" (2000 to 2100). */
export function isDayKey(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = KEY.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

const utcOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** How many days a range covers, both ends included. */
export function rangeDays(r: Range): number {
  return Math.round((utcOf(r.to) - utcOf(r.from)) / DAY_MS) + 1;
}

/** Every day of a range in order. */
export function daysOf(r: Range): string[] {
  const n = Math.min(rangeDays(r), MAX_RANGE_DAYS);
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDays(r.from, i));
}

/** The instants a range runs between: the start of its first India day, the start of the day after its last. */
export function rangeBounds(r: Range): { start: Date; end: Date } {
  return { start: new Date(utcOf(r.from) - IST_OFFSET_MS), end: new Date(utcOf(addDays(r.to, 1)) - IST_OFFSET_MS) };
}

/** A preset as India days, at `now`. */
export function rangeFor(preset: Preset, now: Date): Range {
  const today = istDateKey(now);
  const first = `${today.slice(0, 8)}01`;
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case 'month':
      return { from: first, to: today };
    case 'last-month': {
      const lastDay = addDays(first, -1);
      return { from: `${lastDay.slice(0, 8)}01`, to: lastDay };
    }
  }
}

/** A typed range, checked: real days, start not after end, at most 366 days. */
export function checkRange(input: unknown): { ok: true; range: Range } | { ok: false; error: string } {
  const o = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  if (!isDayKey(o.from) || !isDayKey(o.to)) return { ok: false, error: 'Pick a start and an end date.' };
  const range = { from: o.from, to: o.to };
  if (o.from > o.to) return { ok: false, error: 'Pick a start date on or before the end date.' };
  if (rangeDays(range) > MAX_RANGE_DAYS) return { ok: false, error: `Pick a range of ${MAX_RANGE_DAYS} days or less.` };
  return { ok: true, range };
}

/**
 * The range a reports address asks for: `?from=&to=` when both are given (checked), else `?range=`
 * a preset, else the last 30 days. A bad custom range falls back to the preset, with its error.
 */
export function readRange(params: { range?: unknown; from?: unknown; to?: unknown }, now: Date): { range: Range; preset: Preset | null; error: string | null } {
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  const from = one(params.from);
  const to = one(params.to);
  const p = one(params.range);
  const preset: Preset = (PRESETS as readonly string[]).includes(p as string) ? (p as Preset) : '30d';
  if (from !== undefined || to !== undefined) {
    const c = checkRange({ from, to });
    if (c.ok) return { range: c.range, preset: null, error: null };
    return { range: rangeFor(preset, now), preset, error: c.error };
  }
  return { range: rangeFor(preset, now), preset, error: null };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "5 Mar 2027" from "2027-03-05"; `short` leaves the year off: "5 Mar". */
export function dayLabel(key: string, short = false): string {
  const [y, m, d] = key.split('-').map(Number);
  return short ? `${d} ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "1 Nov to 30 Nov 2026", or one day: "5 Mar 2027". */
export function rangeLabel(r: Range): string {
  if (r.from === r.to) return dayLabel(r.from);
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  return `${dayLabel(r.from, sameYear)} to ${dayLabel(r.to)}`;
}

/** The nearest-rank percentile (0 to 100) of a list of numbers, or null for none. */
export function percentile(values: number[], p: number): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * v.length));
  return v[Math.min(v.length, rank) - 1];
}

/** The median (the mean of the two middle values when there is an even count), or null for none. */
export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** "busradio-takings-2026-11-01-to-2026-11-30.csv" */
export function csvFileName(report: string, r: Range): string {
  return `busradio-${report}-${r.from}-to-${r.to}.csv`;
}
