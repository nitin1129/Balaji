/* A small horizontal bar chart in plain HTML: one row per thing, its name, a bar for its size and
   the value in words. One hue (size, not identity), bars from a shared zero, the value always
   written, and a hover title with the full figure. Reads on a phone without turning sideways. */

export type Bar = { key: string | number; label: string; value: number; display: string; note?: string; href?: string };

export default function BarList({ bars, max, caption }: { bars: Bar[]; max?: number; caption: string }) {
  const top = Math.max(max ?? 0, ...bars.map((b) => b.value), 1);
  return (
    <figure className="dsh-bars">
      <figcaption className="sr-only">{caption}</figcaption>
      <ul className="dsh-bars__list">
        {bars.map((b) => {
          const inner = (
            <>
              <span className="dsh-bars__label">
                {b.label}
                {b.note ? <span className="dsh-bars__note">{b.note}</span> : null}
              </span>
              <span className="dsh-bars__value">{b.display}</span>
              <span className="dsh-bars__track" aria-hidden="true">
                <span className="dsh-bars__bar" style={{ width: `${Math.max(b.value > 0 ? 2 : 0, (b.value / top) * 100)}%` }} />
              </span>
            </>
          );
          return (
            <li key={b.key} className="dsh-bars__row" title={`${b.label}: ${b.display}${b.note ? `, ${b.note}` : ''}`}>
              {b.href ? (
                <a className="dsh-bars__link" href={b.href}>
                  {inner}
                </a>
              ) : (
                <div className="dsh-bars__link">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
