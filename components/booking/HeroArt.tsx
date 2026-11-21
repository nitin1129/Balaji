import BusShape from '@/components/auth/BusShape';

const STARS: [number, number, number, number][] = [
  [30, 22, 1.3, 0.65],
  [96, 54, 0.9, 0.4],
  [168, 16, 1.2, 0.6],
  [236, 46, 1, 0.45],
  [300, 12, 1.5, 0.75],
  [372, 38, 0.9, 0.4],
  [430, 20, 1.2, 0.55],
  [498, 50, 1, 0.45],
  [560, 14, 1.4, 0.7],
  [612, 42, 0.9, 0.4],
];

/**
 * The hero's picture, the same family as the sign-in panel's: a night route with its stops, the
 * part travelled in red, and the bus pulling in to the next stop. Uses the sign-in art's classes
 * (styles/auth), so the two pictures share colours and the arrival moment. Decorative only.
 */
export default function HeroArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 640 170" aria-hidden="true" focusable="false">
      <g className="art-stars">
        {STARS.map(([cx, cy, r, o]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} opacity={o} />
        ))}
      </g>
      <line className="art-road" x1="6" y1="152" x2="634" y2="152" />
      <line className="art-done" x1="24" y1="152" x2="398" y2="152" />
      <g transform="translate(262 86)">
        <g className="art-bus">
          <BusShape />
        </g>
      </g>
      <circle className="art-stop art-stop--past" cx="24" cy="152" r="6" />
      <circle className="art-stop art-stop--past" cx="190" cy="152" r="6" />
      <circle className="art-stop art-stop--next" cx="440" cy="152" r="7" />
      <circle className="art-stop" cx="616" cy="152" r="6" />
    </svg>
  );
}
