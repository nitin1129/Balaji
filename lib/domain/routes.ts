/* Routes in words and numbers, shared by the server (which stores them) and the route editor (which
   previews them as they are typed). No database here. */

/** The longest a route may run: two days from the first stop to the last. */
export const MAX_ROUTE_MINUTES = 48 * 60;
/** A route has at least two stops, and no more than this. */
export const MAX_STOPS = 40;

const spaces = (text: string) => text.trim().replace(/\s+/g, ' ');

/** A city as stored: trimmed, single spaces, each word capitalised ("  chennai " → "Chennai"). */
export function tidyCity(text: string): string {
  return spaces(text)
    .toLowerCase()
    .replace(/(^|[\s(\-.'/])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/** A boarding or drop point as stored: trimmed and single-spaced, the letters kept as typed ("KK Nagar"). */
export function tidyPoint(text: string): string {
  return spaces(text);
}

/** "45 min", "5 h", "8 h 30 min". */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest} min`;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

export function splitMinutes(minutes: number): { hours: number; minutes: number } {
  const m = Math.max(0, Math.round(minutes));
  return { hours: Math.floor(m / 60), minutes: m % 60 };
}

/**
 * Hours and minutes as typed into the editor, as minutes from the start. A blank box counts as 0,
 * but both blank is nothing typed (null), as is anything that is not whole hours and 0 to 59 minutes.
 */
export function joinMinutes(hours: string, minutes: string): number | null {
  const h = hours.trim();
  const m = minutes.trim();
  if (!h && !m) return null;
  if ((h && !/^\d{1,3}$/.test(h)) || (m && !/^\d{1,2}$/.test(m))) return null;
  const mm = m ? Number(m) : 0;
  if (mm > 59) return null;
  return (h ? Number(h) : 0) * 60 + mm;
}

/** "Chennai to Madurai": the name a route gets when none is typed. */
export const defaultRouteName = (fromCity: string, toCity: string) => `${fromCity} to ${toCity}`;
