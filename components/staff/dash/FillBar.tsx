/* How full a trip is: sold seats solid, held seats hatched, the rest empty track. The words beside
   it carry the numbers, so the bar is never the only way to read them. */

export default function FillBar({ total, booked, held, quota }: { total: number; booked: number; held: number; quota?: number }) {
  const t = Math.max(total, 0);
  const pct = (n: number) => (t > 0 ? `${Math.min(100, (n / t) * 100)}%` : '0%');
  const free = Math.max(0, t - booked - held);
  const filled = t > 0 ? Math.round((booked / t) * 100) : 0;
  return (
    <div className="dsh-fill" aria-label={`${booked} of ${t} seats sold, ${held} on hold, ${free} free${quota ? `, ${quota} kept for the conductor` : ''}`}>
      <span className="dsh-fill__text" aria-hidden="true">
        <strong>{filled}%</strong> full
        <span className="dsh-fill__sub">
          {booked}/{t} sold{held ? `, ${held} held` : ''}
        </span>
      </span>
      <span className="dsh-fill__bar" aria-hidden="true">
        <span className="dsh-fill__sold" style={{ width: pct(booked) }} />
        <span className="dsh-fill__held" style={{ width: pct(held) }} />
      </span>
    </div>
  );
}
