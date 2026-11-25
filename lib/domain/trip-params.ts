// The trip page's address, read strictly: /trip/<id>?from=<seq>&to=<seq>. Anything else is NaN, which
// getTripSeatMap turns into a readable message.

/** A trip id: up to 10 digits (an unsigned 32-bit id fits) and a safe integer; NaN otherwise. */
export function parseTripId(value: string): number {
  if (!/^\d{1,10}$/.test(value)) return Number.NaN;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : Number.NaN;
}

/** A stop position on a route: a small whole number ("3" yes; "3.5", "-1", "1e3", "" no). */
export function parseStopSeq(value: string): number {
  return /^\d{1,4}$/.test(value) ? Number(value) : Number.NaN;
}
