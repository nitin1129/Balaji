/* The agents' month view: a calendar of one month, each day that is on sale with how many buses
   leave; tapping a day opens its trips. Days before today or past the book-ahead limit are greyed. */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export default function TripMonth({ month, counts, today, last }: { month: string; counts: Map<string, number>; today: string; last: string }) {
  const [y, m] = month.split('-').map(Number);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // Monday first: getUTCDay() is 0 for Sunday
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: ({ key: string; day: number } | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysIn }, (_, i) => ({ key: `${month}-${String(i + 1).padStart(2, '0')}`, day: i + 1 })),
  ];
  while (cells.length % 7) cells.push(null);

  return (
    <div className="ag-month">
      <div className="ag-month__week" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <ol className="ag-month__grid">
        {cells.map((c, i) => {
          if (!c) return <li key={`x${i}`} className="ag-month__cell" data-blank aria-hidden="true" />;
          const onSale = c.key >= today && c.key <= last;
          const n = counts.get(c.key) ?? 0;
          const words = n === 1 ? '1 bus' : `${n} buses`;
          if (!onSale) {
            return (
              <li key={c.key} className="ag-month__cell" data-off>
                <span className="ag-month__day">{c.day}</span>
              </li>
            );
          }
          if (n === 0) {
            return (
              <li key={c.key} className="ag-month__cell" data-none>
                <span className="ag-month__day">{c.day}</span>
                <span className="ag-month__n">
                  <span aria-hidden="true">0</span>
                  <span className="sr-only">No buses</span>
                </span>
              </li>
            );
          }
          return (
            <li key={c.key} className="ag-month__cell">
              <a className="ag-month__link" href={`/agent/trips?day=${c.key}`} aria-current={c.key === today ? 'date' : undefined}>
                <span className="ag-month__day" aria-hidden="true">
                  {c.day}
                </span>
                <span className="ag-month__n">
                  <span aria-hidden="true">{n}</span>
                  <span className="sr-only">
                    {monthTitle(month).split(' ')[0]} {c.day}: {words}
                  </span>
                </span>
              </a>
            </li>
          );
        })}
      </ol>
      <p className="ag-month__key">The number on each day is how many buses leave. Tap a day for its trips.</p>
    </div>
  );
}
