// Calendar-day labels for the booking pages. A day key ("2026-11-25") is already an India date, so
// it is formatted as UTC here: the device's own zone never moves it.

const DAY = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/** "2026-11-21" -> "Sat, 21 Nov". */
export function dayLabel(key: string): string {
  const parts = Object.fromEntries(DAY.formatToParts(new Date(`${key}T00:00:00Z`)).map((p) => [p.type, p.value]));
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}
