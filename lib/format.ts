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

/**
 * How long ago something happened, for activity lists: "just now", "12 min ago", "3 h ago",
 * "yesterday", then the India date ("Mon, 16 Nov"). A time a little in the future (clock skew)
 * is "just now".
 */
export function formatTimeAgo(at: Date, now: Date = new Date()): string {
  const seconds = Math.floor((now.getTime() - at.getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  if (istDateKey(at) === istDateKey(new Date(now.getTime() - 86_400_000))) return 'yesterday';
  return formatIstDate(at);
}

/** A person's initials for an avatar: "Dev Admin" -> "DA", "Meena" -> "ME", "" -> "?". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return [...words[0]].slice(0, 2).join('').toUpperCase();
  return ([...words[0]][0] + [...words[words.length - 1]][0]).toUpperCase();
}

/** "bus_101" -> "Bus 101": a bus code as people say it. */
export function busLabel(code: string): string {
  const words = code.replace(/[_-]+/g, ' ').trim();
  return words.replace(/^./, (c) => c.toUpperCase());
}

/** A stored phone number for reading: an Indian mobile as "98400 12345", anything else as stored. */
export function formatPhone(phone: string): string {
  return /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

const dayMonthYear = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });

/** "21 Nov, 9:30 PM" in India time, with the year when it is not this year's. */
export function formatIstDateTime(d: Date, now: Date = new Date()): string {
  const parts = Object.fromEntries(dayMonthYear.formatToParts(d).map((p) => [p.type, p.value]));
  const sameYear = parts.year === Object.fromEntries(dayMonthYear.formatToParts(now).map((p) => [p.type, p.value])).year;
  return `${parts.day} ${parts.month}${sameYear ? '' : ` ${parts.year}`}, ${formatIstTime(d)}`;
}

/** The first name and how many others: "Suresh and 1 more". For a narrow cell. */
export function andMore(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names[0]} and ${names.length - 1} more`;
}

/** What switching a bus off leaves behind: "4 trips still to come use this bus. ..." (null for none). */
export function busTripsAheadNote(n: number): string | null {
  if (n <= 0) return null;
  return `${n} ${n === 1 ? 'trip' : 'trips'} still to come ${n === 1 ? 'uses' : 'use'} this bus. They stay on the Trips page and passengers stop seeing them. Open enquiries on them are cancelled.`;
}

/** What switching a person off leaves behind: "4 trips still to come have Ravi. ..." (null for none). */
export function crewTripsAheadNote(n: number, first: string): string | null {
  if (n <= 0) return null;
  return `${n} ${n === 1 ? 'trip' : 'trips'} still to come ${n === 1 ? 'has' : 'have'} ${first}. Change the crew on those trips.`;
}

/** Every name, joined as a sentence would: "Suresh, Murugan K and Bala". */
export function nameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
