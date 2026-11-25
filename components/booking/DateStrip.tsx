import { addDays } from '@/lib/domain/documents';
import KeepLink from './KeepLink';
import { dayLabel } from './days';

const DAYS = 7;

/**
 * A week of dates under the search, each a link to the same search on that day; the chosen day is
 * marked. It starts two days before the chosen one (never before today). Phones show the first five.
 * Each keeps the list's filters and sort (`carry`, plus any changed since the page loaded).
 */
export default function DateStrip({
  from,
  to,
  date,
  today,
  carry,
  lastDate,
}: {
  from: string;
  to: string;
  date: string;
  today: string;
  carry: string;
  /** The last day seats are sold for: later days are shown but not links. */
  lastDate?: string;
}) {
  const back2 = addDays(date, -2);
  const start = back2 < today ? today : back2;
  const days = Array.from({ length: DAYS }, (_, i) => addDays(start, i));
  return (
    <nav className="bk-days" aria-label="Other dates">
      <ol className="bk-days__list">
        {days.map((d) => {
          const [weekday, dayMonth] = dayLabel(d).split(', ');
          const href = `/search?${new URLSearchParams({ from, to, date: d })}${carry ? `&${carry}` : ''}`;
          const words = (
            <>
              <span className="bk-days__wd">{d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : weekday}</span>
              <span className="bk-days__dm">{dayMonth}</span>
            </>
          );
          return (
            <li key={d} className="bk-days__item">
              {lastDate && d > lastDate && d !== date ? (
                <span className="bk-days__day bk-days__day--off" aria-disabled="true" title="Not on sale yet">
                  {words}
                  <span className="sr-only">, not on sale yet</span>
                </span>
              ) : (
                <KeepLink className="bk-days__day" href={href} aria-current={d === date ? 'date' : undefined}>
                  {words}
                </KeepLink>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
