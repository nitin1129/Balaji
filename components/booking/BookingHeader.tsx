import SignOutButton from '@/components/auth/SignOutButton';
import Wordmark from '@/components/auth/Wordmark';
import { BackIcon } from '@/components/auth/icons';
import { homeFor, roleTitle, type SessionUser } from '@/lib/roles';
import ChatDot from '@/components/chat/ChatDot';
import ReturnLink from './ReturnLink';

/**
 * The booking pages' top bar, on the night band: the wordmark, the page's one way back (to the radio
 * unless the page says otherwise), and the account links. Signed out: Log in and Sign up (both coming back here after). A customer: their
 * name, My trips and Sign out. Staff and agents: their name, a link to their own area and Sign out.
 * Links to the radio and the staff areas are plain <a>: each has its own root layout.
 */
export default function BookingHeader({
  me,
  here,
  back = { href: '/', label: 'Back to the radio' },
  account = true,
}: {
  me: SessionUser | null;
  /** False where the page cannot know who is signed in (the error page): no account links at all. */
  account?: boolean;
  /** The page this bar sits on: where Log in and Sign up bring people back to, and which link is current. */
  here: string;
  /** The one way back from this page: the radio by default; My trips goes back to Booking. */
  back?: { href: string; label: string };
}) {
  return (
    <header className="bk-head">
      <div className="bk-head__in">
        <Wordmark tone="night" className="bk-head__wm" />
        <a className="bk-head__back" href={back.href}>
          <BackIcon />
          {back.label}
        </a>
        {account ? (
          <nav className="bk-head__acct" aria-label="Your account">
            {me ? (
              <>
                <span className="bk-head__who">{me.name}</span>
                {me.role === 'customer' ? (
                  <a className="bk-hbtn" href="/account" aria-current={here === '/account' ? 'page' : undefined}>
                    My trips
                    <ChatDot />
                  </a>
                ) : (
                  <a className="bk-hbtn" href={homeFor(me.role)}>
                    {roleTitle(me.role)} area
                  </a>
                )}
                <SignOutButton className="bk-hbtn bk-hbtn--line" to="book" />
              </>
            ) : (
              <>
                <ReturnLink to="/login" fallback={here} className="bk-hbtn">
                  Log in
                </ReturnLink>
                <ReturnLink to="/signup" fallback={here} className="bk-hbtn bk-hbtn--solid">
                  Sign up
                </ReturnLink>
              </>
            )}
          </nav>
        ) : null}
      </div>
    </header>
  );
}
