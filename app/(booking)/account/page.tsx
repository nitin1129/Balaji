import type { Metadata } from 'next';
import SignOutButton from '@/components/auth/SignOutButton';
import AccountShell from '@/components/booking/AccountShell';
import { ArrowIcon, ChatIcon, MailIcon, PhoneIcon, SearchIcon, ShieldIcon, TicketIcon, TrackIcon, UserIcon } from '@/components/booking/icons';
import NextTripStrip from '@/components/booking/NextTripStrip';
import { needHelp } from '@/lib/domain/settings';
import { formatPhone, istDateKey } from '@/lib/format';
import { customerOverview, isOpenEnquiry, isTicketAhead } from '@/lib/server/customer';
import { requireRole } from '@/lib/server/guard';
import { getPublicSettings } from '@/lib/server/settings';
import { getCustomerProfile } from '@/lib/server/users';

export const metadata: Metadata = { title: 'Account · Bus Radio', robots: { index: false } };

/** A customer's own page: their next trip, the ways to everything else, their details, help, and Sign out. */
export default async function AccountPage() {
  const me = await requireRole('customer');
  const now = new Date();
  const [found, overview, site] = await Promise.all([getCustomerProfile(me.id), customerOverview(me, now), getPublicSettings()]);
  // requireRole has just read this person as an active customer; fall back to the session's name
  const profile = found ?? { name: me.name, phone: null, email: null };
  const first = profile.name.trim().split(/\s+/)[0] || 'there';
  const upcoming = overview.tickets.filter((t) => isTicketAhead(t, now)).length;
  const open = overview.enquiries.filter((e) => isOpenEnquiry(e, now));
  const payDue = open.filter((e) => e.pay).length;
  const unread = overview.enquiries.reduce((n, e) => n + e.unread, 0);
  const help = needHelp(site);
  const last = overview.tickets[0] ?? overview.enquiries[0] ?? null;
  const again = last ? `/search?${new URLSearchParams({ from: last.fromCity, to: last.toCity, date: istDateKey(now) })}` : null;

  const places = [
    {
      href: '/account/bookings',
      Icon: TicketIcon,
      title: 'My bookings',
      line: upcoming ? `${upcoming} ${upcoming === 1 ? 'ticket' : 'tickets'} to travel on` : 'Your tickets, upcoming and past',
    },
    {
      href: '/account/enquiries',
      Icon: TrackIcon,
      title: 'Enquiries',
      line: payDue ? `${payDue} waiting for your payment` : open.length ? `${open.length} open, track each step` : 'Track each one from received to ticket',
      hot: payDue > 0,
    },
    {
      href: '/account/chats',
      Icon: ChatIcon,
      title: 'Chats',
      line: unread ? `${unread} unread ${unread === 1 ? 'message' : 'messages'}` : 'Talk to our ticket team or your agent',
      hot: unread > 0,
    },
  ];

  const details = [
    { Icon: UserIcon, label: 'Name', value: profile.name },
    { Icon: PhoneIcon, label: 'Phone', value: profile.phone ? formatPhone(profile.phone) : null },
    { Icon: MailIcon, label: 'Email', value: profile.email },
  ];

  return (
    <AccountShell
      me={me}
      here="/account"
      title={`Hello, ${first}`}
      sub="Your trips, enquiries and chats, all in one place."
      actions={
        again && last ? (
          <a className="bk-btn bk-btn--cream" href={again}>
            <SearchIcon />
            Book again: {last.fromCity} to {last.toCity}
          </a>
        ) : null
      }
    >
      {overview.next ? <NextTripStrip next={overview.next} now={now} /> : null}

      <ul className="bk-places">
        {places.map(({ href, Icon, title, line, hot }) => (
          <li key={href}>
            <a className="bk-place" href={href} data-hot={hot || undefined}>
              <span className="bk-place__icon" aria-hidden="true">
                <Icon />
              </span>
              <span className="bk-place__text">
                <span className="bk-place__title">{title}</span>
                <span className="bk-place__line">{line}</span>
              </span>
              <ArrowIcon className="bk-place__go" />
            </a>
          </li>
        ))}
      </ul>

      <div className="bk-accgrid">
        <section className="bk-panel bk-me" aria-labelledby="bk-me-title">
          <h2 className="bk-panel__title" id="bk-me-title">
            Your details
          </h2>
          <dl className="bk-me__list">
            {details.map(({ Icon, label, value }) => (
              <div className="bk-me__row" key={label}>
                <Icon className="bk-me__icon" />
                <dt>{label}</dt>
                <dd className={value ? undefined : 'bk-me__none'}>{value ?? 'Not given'}</dd>
              </div>
            ))}
          </dl>
          <p className="bk-me__note">The person handling your enquiry uses these to reach you. To change them, ask our ticket team in a chat.</p>
          <SignOutButton className="bk-btn bk-btn--line bk-signout" to="book" />
        </section>

        <section className="bk-panel bk-help2" aria-labelledby="bk-help-title">
          <h2 className="bk-panel__title" id="bk-help-title">
            Help with a booking
          </h2>
          <ul className="bk-help2__list">
            {help?.phone ? (
              <li>
                <a className="bk-help2__way" href={help.phone.href}>
                  <PhoneIcon />
                  <span>
                    <span className="bk-help2__k">Call our ticket team</span>
                    <span className="bk-help2__v">{help.phone.text}</span>
                  </span>
                </a>
              </li>
            ) : null}
            {help?.email ? (
              <li>
                <a className="bk-help2__way" href={help.email.href}>
                  <MailIcon />
                  <span>
                    <span className="bk-help2__k">Write to us</span>
                    <span className="bk-help2__v">{help.email.text}</span>
                  </span>
                </a>
              </li>
            ) : null}
            <li>
              <a className="bk-help2__way" href="/book?chat=team">
                <ChatIcon />
                <span>
                  <span className="bk-help2__k">Chat with our ticket team</span>
                  <span className="bk-help2__v">Start from your bus</span>
                </span>
              </a>
            </li>
          </ul>
          <p className="bk-help2__trust">
            <ShieldIcon />
            Seat numbers are confirmed by our team or the conductor. We never ask for card details: you pay by UPI only, from the link we send.
          </p>
        </section>
      </div>
    </AccountShell>
  );
}
