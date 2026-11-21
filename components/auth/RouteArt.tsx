import BusShape from './BusShape';

const STARS: [number, number, number, number][] = [
  [40, 18, 1.4, 0.7],
  [118, 44, 1, 0.45],
  [196, 12, 1.2, 0.6],
  [262, 52, 0.9, 0.35],
  [318, 22, 1.5, 0.75],
  [392, 40, 1, 0.5],
  [452, 14, 1.2, 0.55],
];

/** The brand panel's picture: a night route with its stops, the line travelled so far in red,
 *  and the bus pulling in to the next stop. Decorative only. */
export default function RouteArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 480 170" aria-hidden="true" focusable="false">
      <g className="art-stars">
        {STARS.map(([cx, cy, r, o]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} opacity={o} />
        ))}
      </g>
      <line className="art-road" x1="8" y1="152" x2="472" y2="152" />
      <line className="art-done" x1="24" y1="152" x2="300" y2="152" />
      <g transform="translate(186 86)">
        <g className="art-bus">
          <BusShape />
        </g>
      </g>
      <circle className="art-stop art-stop--past" cx="24" cy="152" r="6" />
      <circle className="art-stop art-stop--past" cx="150" cy="152" r="6" />
      <circle className="art-stop art-stop--next" cx="340" cy="152" r="7" />
      <circle className="art-stop" cx="456" cy="152" r="6" />
    </svg>
  );
}
