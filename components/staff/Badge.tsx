/* A status label: a dot plus words, never colour alone.
   success = running / done, warning = needs setup, danger = a problem, info = for your attention,
   neutral = off or not started. */

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export default function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return (
    <span className={`st-badge st-badge--${tone}`}>
      <span className="st-badge__dot" aria-hidden="true" />
      {children}
    </span>
  );
}
