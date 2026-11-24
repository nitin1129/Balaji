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

/** Midnight in India at the start of a YYYY-MM-DD day, as a UTC instant. */
export function istMidnight(day: string): Date {
  return expandSchedule({ departTime: '00:00', weekdays: 127, dateFrom: day, dateTo: day })[0];
}

/** Every day of the week, and Monday to Saturday: the two shortcuts on the schedule form. */
export const EVERY_DAY = 127;
export const MON_TO_SAT = 126;
/** A schedule makes trips for at most this many days at a time (it can be extended later). */
export const MAX_SCHEDULE_DAYS = 180;

/** Monday first, as people read a week. */
export const WEEK_DAYS = [
  { bit: 2, short: 'Mon', name: 'Monday' },
  { bit: 4, short: 'Tue', name: 'Tuesday' },
  { bit: 8, short: 'Wed', name: 'Wednesday' },
  { bit: 16, short: 'Thu', name: 'Thursday' },
  { bit: 32, short: 'Fri', name: 'Friday' },
  { bit: 64, short: 'Sat', name: 'Saturday' },
  { bit: 1, short: 'Sun', name: 'Sunday' },
] as const;

/** "Every day", "Mon to Sat", "Mon, Wed and Fri", "Sat and Sun": a run of three or more is a span. */
export function describeDays(mask: number): string {
  if ((mask & EVERY_DAY) === EVERY_DAY) return 'Every day';
  const on = WEEK_DAYS.map((d) => (mask & d.bit) !== 0);
  const groups: string[] = [];
  for (let i = 0; i < WEEK_DAYS.length; ) {
    if (!on[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < WEEK_DAYS.length && on[j + 1]) j++;
    if (j - i >= 2) groups.push(`${WEEK_DAYS[i].short} to ${WEEK_DAYS[j].short}`);
    else for (let k = i; k <= j; k++) groups.push(WEEK_DAYS[k].short);
    i = j + 1;
  }
  if (groups.length === 0) return 'No days';
  return groups.length === 1 ? groups[0] : `${groups.slice(0, -1).join(', ')} and ${groups[groups.length - 1]}`;
}

/** "21:30" -> "9:30 PM": a schedule's time as people read it. Anything else is returned as it is. */
export function formatClock(hhmm: string): string {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}
