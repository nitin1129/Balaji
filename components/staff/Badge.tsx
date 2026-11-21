/* A status label: a dot plus words, never colour alone.
   success = running / done, warning = needs setup, danger = a problem, info = for your attention,
   neutral = off or not started. `plain` is not a status but a kind (a role, a type): outlined,
   no dot, so it never reads as one. */

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'plain';

export default function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return (
    <span className={`st-badge st-badge--${tone}`}>
      {tone === 'plain' ? null : <span className="st-badge__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
