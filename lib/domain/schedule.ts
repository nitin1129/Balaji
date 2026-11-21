// Which days a repeating schedule runs on. India has no daylight saving (always UTC+5:30),
// so everything here is plain arithmetic and does not depend on the machine's time zone.

const IST_OFFSET_MINUTES = 330;
const DAY_MS = 86_400_000;

/** Weekday bits: Sun=1, Mon=2, Tue=4, Wed=8, Thu=16, Fri=32, Sat=64 (127 = every day). */
export function weekdayBitOf(dateKey: string): number {
  const [y, m, d] = parseDateKey(dateKey);
  return 1 << new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function parseDateKey(key: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) throw new Error(`Bad date "${key}", expected YYYY-MM-DD`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** UTC instants for every IST date in range (inclusive) whose weekday bit is set. */
export function expandSchedule(s: {
  departTime: string;
  weekdays: number;
  dateFrom: string;
  dateTo: string;
}): Date[] {
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s.departTime);
  if (!time) throw new Error(`Bad time "${s.departTime}", expected HH:MM`);
  const minutesIntoDay = Number(time[1]) * 60 + Number(time[2]);

  const [fy, fm, fd] = parseDateKey(s.dateFrom);
  const [ty, tm, td] = parseDateKey(s.dateTo);
  const last = Date.UTC(ty, tm - 1, td);

  const out: Date[] = [];
  for (let day = Date.UTC(fy, fm - 1, fd); day <= last; day += DAY_MS) {
    if (!(s.weekdays & (1 << new Date(day).getUTCDay()))) continue;
    // the IST wall time, minus the IST offset, is the UTC instant
    out.push(new Date(day + (minutesIntoDay - IST_OFFSET_MINUTES) * 60_000));
  }
  return out;
}
