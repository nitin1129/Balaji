// Money is whole paise everywhere; it only becomes rupees when shown.
// Every time shown to a person is India time, whatever the server's own zone is.

const TZ = 'Asia/Kolkata';

const rupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

const time = new Intl.DateTimeFormat('en-IN', {
  timeZone: TZ,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const date = new Intl.DateTimeFormat('en-IN', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

// en-CA writes a calendar day as YYYY-MM-DD
const dateKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 125000 paise -> "₹1,250" (whole rupees, Indian digit grouping). */
export function formatRupees(paise: number): string {
  return `₹${rupees.format(Math.round(paise) / 100)}`;
}

/** "9:30 PM" in India time. */
export function formatIstTime(d: Date): string {
  return time.format(d).replace(/\s?([ap])m$/i, (_, m: string) => ` ${m.toUpperCase()}M`);
}

/** "Fri, 20 Nov" in India time. */
export function formatIstDate(d: Date): string {
  const parts = Object.fromEntries(date.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}

/** The India calendar day as "2026-11-20". */
export function istDateKey(d: Date): string {
  return dateKey.format(d);
}
