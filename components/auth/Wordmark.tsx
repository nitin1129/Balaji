/** "Bus Radio" in the radio's painted headline letters. A plain link (a full page load) when it
 *  points at the radio, because the radio has its own root layout and engines. */
export default function Wordmark({
  tone,
  href = '/radio',
  className = '',
}: {
  tone: 'night' | 'paper';
  href?: string;
  className?: string;
}) {
  return (
    <a className={`wm wm--${tone} ${className}`.trim()} href={href} aria-label="Bus Radio, back to the radio">
      Bus Radio
    </a>
  );
}
