import { formatPaise } from '@/lib/domain/upi';
import type { CommissionSummary } from '@/lib/server/commission';

/* Commission earned per month (India time), net of reversals: one gold bar each, with the figure
   beside it, so the bar is never the only way to read it. */

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function MonthBars({ months }: { months: CommissionSummary['months'] }) {
  const net = months.map((m) => Math.max(0, m.earnedPaise + m.reversedPaise));
  const top = Math.max(1, ...net);
  return (
    <ul className="py-bars">
      {months.map((m, i) => (
        <li key={m.month} className="py-bar">
          <span>{MONTH.format(new Date(`${m.month}-01T00:00:00Z`))}</span>
          <span className="py-bar__track" aria-hidden="true">
            <span className="py-bar__fill" style={{ width: `${(net[i] / top) * 100}%` }} />
          </span>
          <span className="py-bar__val">
            {formatPaise(net[i])}
            <span className="sr-only">
              {' '}
              from {m.bookings} {m.bookings === 1 ? 'booking' : 'bookings'}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
