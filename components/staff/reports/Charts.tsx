/* Hand-made SVG charts for the reports, server-rendered, no library. One hue (magnitude, not
   identity), thin marks from a shared zero, a recessive top line with its value, the day labels in
   HTML underneath (thinned when there are many), a hover title on every mark, and an aria summary;
   the full table under each chart is the table view. No grow-in motion. */

export type Point = { key: string; label: string; value: number; display: string };

/** Which labels to print so they never collide: about 8 across, always the first and last. */
function showLabel(i: number, n: number): boolean {
  if (n <= 10) return true;
  const step = Math.ceil(n / 8);
  return i === 0 || i === n - 1 || (i % step === 0 && n - 1 - i >= step / 2);
}

export function ColumnChart({ points, summary, topDisplay }: { points: Point[]; summary: string; topDisplay: (v: number) => string }) {
  const top = Math.max(1, ...points.map((p) => p.value));
  const n = Math.max(1, points.length);
  const slot = 100 / n;
  const gap = n > 60 ? 0 : Math.min(slot * 0.3, 2);
  return (
    <figure className="rp-chart">
      <div className="rp-chart__top" aria-hidden="true">
        {topDisplay(top)}
      </div>
      <svg className="rp-chart__svg" role="img" aria-label={summary} width="100%" height="160">
        <line x1="0" x2="100%" y1="1" y2="1" className="rp-chart__grid" />
        <line x1="0" x2="100%" y1="80" y2="80" className="rp-chart__grid" />
        {points.map((p, i) => {
          const h = p.value > 0 ? Math.max(2, (p.value / top) * 158) : 0;
          return (
            <g key={p.key} className="rp-chart__mark">
              {h > 0 ? <rect x={`${i * slot + gap / 2}%`} y={160 - h} width={`${Math.max(0.2, slot - gap)}%`} height={h} rx={n > 40 ? 0 : 3} className="rp-chart__bar" /> : null}
              <rect x={`${i * slot}%`} y="0" width={`${slot}%`} height="160" className="rp-chart__hit">
                <title>{`${p.label}: ${p.display}`}</title>
              </rect>
            </g>
          );
        })}
        <line x1="0" x2="100%" y1="159.5" y2="159.5" className="rp-chart__base" />
      </svg>
      <ol className="rp-chart__labels" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {points.map((p, i) => (
          <li key={p.key}>{showLabel(i, n) ? p.label : ''}</li>
        ))}
      </ol>
    </figure>
  );
}

/** A line over days, 0 to 100 %. Days with nothing to measure leave a gap in the line. */
export function PercentLine({ points, summary }: { points: { key: string; label: string; value: number | null }[]; summary: string }) {
  const n = Math.max(1, points.length);
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 100 - v;
  const runs: string[] = [];
  let cur: string[] = [];
  points.forEach((p, i) => {
    if (p.value === null) {
      if (cur.length) runs.push(cur.join(' '));
      cur = [];
    } else cur.push(`${x(i).toFixed(2)},${y(p.value).toFixed(2)}`);
  });
  if (cur.length) runs.push(cur.join(' '));
  return (
    <figure className="rp-chart">
      <div className="rp-chart__top" aria-hidden="true">
        100 %
      </div>
      <svg className="rp-chart__svg" role="img" aria-label={summary} width="100%" height="160" viewBox="0 -1 100 102" preserveAspectRatio="none">
        <line x1="0" x2="100" y1="0" y2="0" className="rp-chart__grid" vectorEffect="non-scaling-stroke" />
        <line x1="0" x2="100" y1="50" y2="50" className="rp-chart__grid" vectorEffect="non-scaling-stroke" />
        <line x1="0" x2="100" y1="100" y2="100" className="rp-chart__base" vectorEffect="non-scaling-stroke" />
        {runs.map((r, i) =>
          r.includes(' ') ? (
            <polyline key={i} points={r} className="rp-chart__line" vectorEffect="non-scaling-stroke" />
          ) : (
            <line key={i} x1={r.split(',')[0]} x2={r.split(',')[0]} y1={r.split(',')[1]} y2={r.split(',')[1]} className="rp-chart__dot" vectorEffect="non-scaling-stroke" />
          ),
        )}
        {points.map((p, i) => (
          <rect key={p.key} x={Math.max(0, x(i) - 50 / n)} y="-1" width={100 / n} height="102" className="rp-chart__hit">
            <title>{`${p.label}: ${p.value === null ? 'no trips left' : `${p.value} % full`}`}</title>
          </rect>
        ))}
      </svg>
      <ol className="rp-chart__labels" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {points.map((p, i) => (
          <li key={p.key}>{showLabel(i, n) ? p.label : ''}</li>
        ))}
      </ol>
    </figure>
  );
}

/** A figure with its name, and a line under it when it needs one. */
export function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rp-tile">
      <dt className="rp-tile__label">{label}</dt>
      <dd className="rp-tile__value">{value}</dd>
      {note ? <dd className="rp-tile__note">{note}</dd> : null}
    </div>
  );
}
