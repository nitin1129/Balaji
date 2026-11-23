import { SEAT_CLASSES, type FareRow } from '@/lib/domain/fares';
import { MAX_STOPS } from '@/lib/domain/routes';
import type { SurchargeErrors, SurchargeInput } from '@/lib/server/fares';

/* What the fares grid and the surcharge form send, read before anything is saved. Kept apart from
   fare-actions.ts (a 'use server' file may only export actions) so it can be tested on its own.
   Nothing is ever quietly dropped or widened: too much, or a value that can't be read, comes back
   as a readable error. */

/** The most fares one save can hold: every pair of stops on the longest route, in every class. */
export const MAX_FARE_ROWS = ((MAX_STOPS * (MAX_STOPS - 1)) / 2) * SEAT_CLASSES.length;

type Fields = Record<string, unknown>;
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const num = (value: unknown) => (typeof value === 'number' ? value : Number.NaN);
const whole = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined);
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() ? value.slice(0, 40) : null);
/** Nothing chosen: absent, null or an empty string. */
const blank = (value: unknown) => value === undefined || value === null || value === '';

export type ParsedFares = { ok: true; rows: FareRow[]; stopIds?: number[] } | { ok: false; errors: Record<string, string> };

/** The grid's `rows` and `stopIds`; more rows than any route can have is refused, not cut short. */
export function parseFaresInput(input: unknown): ParsedFares {
  const f = fields(input);
  const raw = Array.isArray(f.rows) ? f.rows : [];
  if (raw.length > MAX_FARE_ROWS) {
    return { ok: false, errors: { form: 'Not saved: too many fares in one save. Reload the page and try again.' } };
  }
  const rows: FareRow[] = raw.map((item) => {
    const r = fields(item);
    return { fromSeq: num(r.fromSeq), toSeq: num(r.toSeq), seatClass: r.seatClass as FareRow['seatClass'], amountPaise: num(r.amountPaise) };
  });
  if (Array.isArray(f.stopIds) && f.stopIds.length > MAX_STOPS) {
    return { ok: false, errors: { form: 'Not saved: the route’s stops have changed. Reload the page and try again.' } };
  }
  const stopIds = Array.isArray(f.stopIds) ? f.stopIds.map(num) : undefined;
  return { ok: true, rows, stopIds };
}

export type ParsedSurcharge = { ok: true; input: SurchargeInput } | { ok: false; errors: SurchargeErrors };

/**
 * The surcharge form's fields. A blank route, bus or set of days means every one of them; one
 * that was sent but can't be read is an error, so a broken form never turns "Pongal on one route"
 * into "Pongal everywhere".
 */
export function parseSurchargeInput(input: unknown): ParsedSurcharge {
  const f = fields(input);
  const errors: SurchargeErrors = {};

  let routeId: number | null = null;
  if (!blank(f.routeId)) {
    const id = whole(f.routeId);
    if (id === undefined) errors.routeId = 'Choose the route again';
    else routeId = id;
  }
  let busId: number | null = null;
  if (!blank(f.busId)) {
    const id = whole(f.busId);
    if (id === undefined) errors.busId = 'Choose the bus again';
    else busId = id;
  }
  let weekdays: number | null = null;
  if (!blank(f.weekdays)) {
    if (typeof f.weekdays !== 'number' || !Number.isSafeInteger(f.weekdays)) errors.weekdays = 'Pick the days again';
    else weekdays = f.weekdays;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    input: {
      id: f.id === undefined || f.id === null ? undefined : (whole(f.id) ?? -1),
      name: typeof f.name === 'string' ? f.name.slice(0, 400) : '',
      percent: num(f.percent),
      dateFrom: textOrNull(f.dateFrom),
      dateTo: textOrNull(f.dateTo),
      weekdays,
      routeId,
      busId,
      isActive: f.isActive !== false,
    },
  };
}
