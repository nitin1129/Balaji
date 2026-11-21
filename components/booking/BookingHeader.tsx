import SignOutButton from '@/components/auth/SignOutButton';
import Wordmark from '@/components/auth/Wordmark';
import { BackIcon } from '@/components/auth/icons';
import { homeFor, roleTitle, type SessionUser } from '@/lib/roles';

/**
 * The booking pages' top bar, on the night band: the wordmark, the way back to the radio, and the
 * account links. Signed out: Log in and Sign up (both coming back here after). A customer: their
 * name, My trips and Sign out. Staff and agents: their name, a link to their own area and Sign out.
 * Links to the radio and the staff areas are plain <a>: each has its own root layout.
 */
export default function BookingHeader({
  me,
  here,
}: {
  me: SessionUser | null;
  /** The page this bar sits on: where Log in and Sign up bring people back to, and which link is current. */
  here: '/book' | '/account';
}) {
  const back = encodeURIComponent(here);
  return (
    <header className="bk-head">
      <div className="bk-head__in">
        <Wordmark tone="night" className="bk-head__wm" />
        <a className="bk-head__back" href="/">
          <BackIcon />
          Back to the radio
        </a>
        <nav className="bk-head__acct" aria-label="Your account">
          {me ? (
            <>
              <span className="bk-head__who">{me.name}</span>
              {me.role === 'customer' ? (
                <a className="bk-hbtn" href="/account" aria-current={here === '/account' ? 'page' : undefined}>
                  My trips
                </a>
              ) : (
                <a className="bk-hbtn" href={homeFor(me.role)}>
                  {roleTitle(me.role)} area
                </a>
              )}
              <SignOutButton className="bk-hbtn bk-hbtn--line" />
            </>
          ) : (
            <>
              <a className="bk-hbtn" href={`/login?next=${back}`}>
                Log in
              </a>
              <a className="bk-hbtn bk-hbtn--solid" href={`/signup?next=${back}`}>
                Sign up
              </a>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
