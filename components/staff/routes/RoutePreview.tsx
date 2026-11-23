import { formatDuration } from '@/lib/domain/routes';

/* The route as it is being typed, drawn as a line: each stop a dot with its time from the start,
   its city and point, and the whole trip's length on top. The line between two stops is as long as
   the drive between them (within limits), so a quick hop and a five-hour stretch look different at a
   glance. Stops with no city or time yet show as gaps: the drawing never claims more than was typed. */

/** The space under a stop, in px, for a drive of `leg` minutes out of `total`. */
const gapFor = (leg: number | null, total: number | null) =>
  leg === null || total === null || total <= 0 ? 32 : Math.round(Math.min(140, Math.max(22, 22 + (180 * leg) / total)));

export type PreviewStop = { key: string; city: string; point: string; minutes: number | null };

export default function RoutePreview({ stops }: { stops: PreviewStop[] }) {
  const first = stops[0];
  const last = stops[stops.length - 1];
  const total = stops.length >= 2 && last.minutes !== null ? last.minutes : null;
  const named = stops.filter((s) => s.city).length;

  // a time that is not later than the one before is drawn as a problem, not as a trip back in time
  let latest = 0;
  const inOrder = stops.map((s, i) => {
    if (i === 0) return true;
    const ok = s.minutes !== null && s.minutes > latest;
    if (ok) latest = s.minutes!;
    return ok;
  });

  return (
    <aside className="rt-preview" aria-labelledby="rt-h-preview">
      <div className="rt-preview__inner">
        <h2 className="sf-section__title" id="rt-h-preview">
          Preview
        </h2>
        {named === 0 ? (
          <p className="rt-preview__empty">Type the stops and the route is drawn here, with the time to each.</p>
        ) : (
          <>
            <p className="rt-preview__sum">
              <span className="rt-preview__total">{total !== null && total > 0 ? formatDuration(total) : 'Time not set'}</span>
              <span className="rt-preview__ends">
                {first.city || '?'} to {last.city || '?'}, {stops.length} stops
              </span>
            </p>
            <ol className="rt-line">
              {stops.map((s, i) => {
                const prev = i > 0 ? stops[i - 1].minutes : null;
                const leg = i > 0 && s.minutes !== null && prev !== null && s.minutes > prev ? s.minutes - prev : null;
                const next = stops[i + 1];
                const nextLeg = next && next.minutes !== null && s.minutes !== null && next.minutes > s.minutes ? next.minutes - s.minutes : null;
                const bad = !inOrder[i];
                return (
                  <li
                    key={s.key}
                    className={`rt-line__stop${i === 0 || i === stops.length - 1 ? ' is-end' : ''}${bad ? ' is-bad' : ''}`}
                    style={next ? ({ '--rt-gap': `${gapFor(nextLeg, total)}px` } as React.CSSProperties) : undefined}
                  >
                    <span className="rt-line__time">{s.minutes === null ? 'No time' : i === 0 ? 'Start' : formatDuration(s.minutes)}</span>
                    <span className="rt-line__dot" aria-hidden="true" />
                    <span className="rt-line__place">
                      <span className={s.city ? 'rt-line__city' : 'rt-line__city is-blank'}>{s.city || `Stop ${i + 1}`}</span>
                      {s.point ? <span className="rt-line__point">{s.point}</span> : null}
                      {bad && s.minutes !== null ? <span className="rt-line__warn">Earlier than the stop before</span> : null}
                      {leg !== null ? <span className="sr-only">{`, ${formatDuration(leg)} after the stop before`}</span> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </aside>
  );
}
