import { formatRupees } from '@/lib/format';

/* Seven India days as small columns from a shared baseline, today last and marked. Each column has
   a hover title with the day and amount; the list underneath is the table view for screen readers. */

const dayName = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
};

export default function DayBars({ days, today }: { days: { key: string; paise: number }[]; today: string }) {
  const top = Math.max(1, ...days.map((d) => d.paise));
  return (
    <figure className="dsh-days">
      <figcaption className="sr-only">Takings by day, last 7 days</figcaption>
      <ol className="dsh-days__cols">
        {days.map((d) => (
          <li key={d.key} className="dsh-days__col" data-today={d.key === today || undefined} title={`${dayName(d.key)}: ${formatRupees(d.paise)}`}>
            <span className="dsh-days__track" aria-hidden="true">
              <span className="dsh-days__bar" style={{ height: `${d.paise > 0 ? Math.max(4, (d.paise / top) * 100) : 0}%` }} />
            </span>
            <span className="dsh-days__day">{d.key === today ? 'Today' : dayName(d.key)}</span>
            <span className="sr-only">{formatRupees(d.paise)}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
