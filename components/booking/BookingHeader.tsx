import SignOutButton from '@/components/auth/SignOutButton';
import Wordmark from '@/components/auth/Wordmark';
import { BackIcon } from '@/components/auth/icons';
import ChatBadge from '@/components/chat/ChatBadge';
import { homeFor, roleTitle, type SessionUser } from '@/lib/roles';
import { ChatIcon, SearchIcon, TicketIcon, TrackIcon, UserIcon } from './icons';
import ReturnLink from './ReturnLink';

/** The customer's five places, the same order on the top bar and the phone's tab bar. */
export const CUSTOMER_TABS = [
  { href: '/book', label: 'Book', Icon: SearchIcon, match: ['/book', '/search', '/trip'] },
  { href: '/account/bookings', label: 'My bookings', Icon: TicketIcon, match: ['/account/bookings', '/t/'] },
  { href: '/account/enquiries', label: 'Enquiries', Icon: TrackIcon, match: ['/account/enquiries'] },
  { href: '/account/chats', label: 'Chats', Icon: ChatIcon, match: ['/account/chats'] },
  { href: '/account', label: 'Account', Icon: UserIcon, match: ['/account'] },
] as const;

/** Which tab a page belongs to: the longest matching prefix wins (/account/chats is Chats, not Account). */
export function currentTab(here: string): string | null {
  const path = here.split('?')[0];
  let best: { href: string; len: number } | null = null;
  for (const t of CUSTOMER_TABS) {
    for (const m of t.match) {
      const hit = m.endsWith('/') ? path.startsWith(m) : path === m || path.startsWith(`${m}/`);
      if (hit && (!best || m.length > best.len)) best = { href: t.href, len: m.length };
    }
  }
  return best?.href ?? null;
}

/**
 * The booking pages' top bar on the night band, and the customer's way around.
 * Signed in as a customer: Book, My bookings, Enquiries, Chats (with the unread count) and Account,
 * along the top on wide screens and as a tab bar at the foot of a phone's screen.
 * Signed out: Book, Log in and Sign up (both coming back to this page after).
 * Staff and agents: their name, a link to their own area and Sign out.
 * `flow` hides the phone's tab bar on a page that keeps its own action bar at the foot (the seat map).
 * Links to the radio and the staff areas are plain <a>: each has its own root layout.
 */
export default function BookingHeader({
  me,
  here,
  back = { href: '/radio', label: 'Back to the radio' },
  account = true,
  flow = false,
}: {
  me: SessionUser | null;
  /** False where the page cannot know who is signed in (the error page): no account links at all. */
  account?: boolean;
  /** The page this bar sits on: where Log in and Sign up bring people back to, and which link is current. */
  here: string;
  /** The one way back from this page: the radio by default. */
  back?: { href: string; label: string } | null;
  /** A step-by-step page with its own bar at the foot: no tab bar on phones. */
  flow?: boolean;
}) {
  const customer = me?.role === 'customer';
  const tab = currentTab(here);
  const tabs = account && (customer || !me) ? (customer ? CUSTOMER_TABS : CUSTOMER_TABS.slice(0, 1)) : [];

  return (
    <header className="bk-head" data-flow={flow || undefined}>
      <div className="bk-head__in">
        <Wordmark tone="night" className="bk-head__wm" />

        {tabs.length ? (
          <nav className="bk-topnav" aria-label="Main">
            <ul>
              {tabs.map(({ href, label, Icon }) => (
                <li key={href}>
                  <a className="bk-topnav__a" href={href} aria-current={tab === href ? 'page' : undefined}>
                    <Icon className="bk-topnav__icon" />
                    {label}
                    {href === '/account/chats' ? <ChatBadge /> : null}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        {back ? (
          <a className="bk-head__back" href={back.href}>
            <BackIcon />
            {back.label}
          </a>
        ) : null}

        {account ? (
          <div className="bk-head__acct">
            {me ? (
              customer ? (
                <a className="bk-head__me" href="/account" title="Your account">
                  <span className="bk-head__avatar" aria-hidden="true">
                    {me.name.trim().charAt(0).toUpperCase() || 'Y'}
                  </span>
                  <span className="bk-head__who">{me.name}</span>
                </a>
              ) : (
                <>
                  <span className="bk-head__who">{me.name}</span>
                  <a className="bk-hbtn" href={homeFor(me.role)}>
                    {roleTitle(me.role)} area
                  </a>
                  <SignOutButton className="bk-hbtn bk-hbtn--line" to="book" />
                </>
              )
            ) : (
              <>
                <ReturnLink to="/login" fallback={here} className="bk-hbtn bk-head__auth">
                  Log in
                </ReturnLink>
                <ReturnLink to="/signup" fallback={here} className="bk-hbtn bk-hbtn--solid bk-head__auth">
                  Sign up
                </ReturnLink>
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* phones: the same places as a tab bar at the foot of the screen, in thumb reach */}
      {account && !flow && (customer || !me) ? (
        <nav className="bk-tabs" aria-label="Main, tab bar">
          <ul className="bk-tabs__list" data-count={customer ? 5 : 3}>
            {customer ? (
              CUSTOMER_TABS.map(({ href, label, Icon }) => (
                <li key={href}>
                  <a className="bk-tabs__a" href={href} aria-current={tab === href ? 'page' : undefined}>
                    <span className="bk-tabs__icon">
                      <Icon />
                      {href === '/account/chats' ? <ChatBadge className="bk-badge bk-badge--dot" /> : null}
                    </span>
                    <span className="bk-tabs__label">{label === 'My bookings' ? 'Bookings' : label}</span>
                  </a>
                </li>
              ))
            ) : (
              <>
                <li>
                  <a className="bk-tabs__a" href="/book" aria-current={tab === '/book' ? 'page' : undefined}>
                    <span className="bk-tabs__icon">
                      <SearchIcon />
                    </span>
                    <span className="bk-tabs__label">Book</span>
                  </a>
                </li>
                <li>
                  <ReturnLink to="/login" fallback={here} className="bk-tabs__a">
                    <span className="bk-tabs__icon">
                      <UserIcon />
                    </span>
                    <span className="bk-tabs__label">Log in</span>
                  </ReturnLink>
                </li>
                <li>
                  <ReturnLink to="/signup" fallback={here} className="bk-tabs__a bk-tabs__a--solid">
                    <span className="bk-tabs__icon">
                      <TicketIcon />
                    </span>
                    <span className="bk-tabs__label">Sign up</span>
                  </ReturnLink>
                </li>
              </>
            )}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
