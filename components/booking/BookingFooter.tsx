import Wordmark from '@/components/auth/Wordmark';
import type { SessionUser } from '@/lib/roles';

/** The foot of the booking pages: the wordmark, one line about us, and the way back to the radio. */
export default function BookingFooter({ me }: { me: SessionUser | null }) {
  return (
    <footer className="bk-foot">
      <div className="bk-foot__in">
        <div className="bk-foot__brand">
          <Wordmark tone="paper" className="bk-foot__wm" />
          <p className="bk-foot__line">Old songs on the radio, seats on our own buses.</p>
        </div>
        <nav className="bk-foot__links" aria-label="More">
          <a href="/">Back to the radio</a>
          <a href="/book">Book a ticket</a>
          {me?.role === 'customer' ? <a href="/account">My trips</a> : null}
          {me ? null : <a href="/login?next=%2Fbook">Log in</a>}
        </nav>
      </div>
    </footer>
  );
}
