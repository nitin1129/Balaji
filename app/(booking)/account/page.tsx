import type { Metadata } from 'next';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import { MailIcon, PhoneIcon, TicketIcon, UserIcon } from '@/components/booking/icons';
import EnquiryTicket from '@/components/booking/EnquiryTicket';
import MyTripsCancel from '@/components/booking/MyTripsCancel';
import NextTripCard, { TicketRow } from '@/components/booking/NextTripCard';
import { formatPhone, istDateKey } from '@/lib/format';
import { customerHome, type OpenEnquiryStatus } from '@/lib/server/dashboards';
import { requireRole } from '@/lib/server/guard';
import { getCustomerProfile } from '@/lib/server/users';
import '@/styles/booking/mytrips.css';

export const metadata: Metadata = { title: 'My trips · Bus Radio', robots: { index: false } };

const STATUS_WORDS: Record<OpenEnquiryStatus, [string, string]> = {
  sent: ['waiting to be picked up', 'waiting to be picked up'],
  claimed: ['picked up', 'picked up'],
  seats_held: ['with seats held', 'with seats held'],
  payment_check: ['in payment check', 'in payment check'],
};

/** A customer's own page: the next trip up front, then what is coming, what has been, and their details. */
export default async function AccountPage() {
  const me = await requireRole('customer');
  const now = new Date();
  // requireRole has just read this person as an active customer; fall back to the session's name
  const [found, home] = await Promise.all([getCustomerProfile(me.id), customerHome(me, now)]);
  const profile = found ?? { name: me.name, phone: null, email: null };
  const up = home.upcoming.tickets.length + home.upcoming.enquiries.length;
  const earlier = home.earlier.tickets.length + home.earlier.enquiries.length;
  const nothing = !home.next && up === 0 && earlier === 0;
  const statusLine = (Object.keys(STATUS_WORDS) as OpenEnquiryStatus[])
    .filter((k) => home.enquiryStatus[k] > 0)
    .map((k) => `${home.enquiryStatus[k]} ${STATUS_WORDS[k][home.enquiryStatus[k] === 1 ? 0 : 1]}`);
  const again = home.bookAgain
    ? `/search?${new URLSearchParams({ from: home.bookAgain.fromCity, to: home.bookAgain.toCity, date: istDateKey(now) })}`
    : null;

  const details = [
    { Icon: UserIcon, label: 'Name', value: profile.name },
    { Icon: PhoneIcon, label: 'Phone', value: profile.phone ? formatPhone(profile.phone) : null },
    { Icon: MailIcon, label: 'Email', value: profile.email },
  ];

  return (
    <div className="bk bk--account">
      <div className="bk-night bk-night--short">
        <BookingHeader me={me} here="/account" back={{ href: '/book', label: 'Booking' }} />
      </div>

      <main className="bk-acct">
        <div className="bk-acct__top">
          <h1 className="bk-acct__title">My trips</h1>
          {again && home.bookAgain ? (
            <a className="bk-btn bk-btn--line bk-again" href={again}>
              Book again: {home.bookAgain.fromCity} to {home.bookAgain.toCity}
            </a>
          ) : null}
        </div>

        {home.next ? <NextTripCard next={home.next} now={now} /> : null}
        <MyTripsCancel me={me} />

        <div className="bk-acct__grid">
          <section className={nothing ? 'bk-panel bk-trips' : 'bk-trips'} aria-labelledby="bk-trips-title">
            {nothing ? (
              <>
                <h2 className="bk-panel__title" id="bk-trips-title">
                  Your trips
                </h2>
                <div className="bk-empty">
                  <span className="bk-empty__icon" aria-hidden="true">
                    <TicketIcon />
                  </span>
                  <p className="bk-empty__title">No trips yet</p>
                  <p className="bk-empty__text">
                    When you send an enquiry for a bus, it shows up here with its status, from sent to ticket issued.
                  </p>
                  <a className="bk-btn" href="/book">
                    Find a bus
                  </a>
                </div>
              </>
            ) : (
              <>
                <h2 className="bk-trips__h bk-trips__h--first" id="bk-trips-title">
                  Coming up
                </h2>
                {up && statusLine.length ? <p className="bk-mt-status">Enquiries: {statusLine.join(', ')}.</p> : null}
                {up ? (
                  <ul className="bk-trips__list">
                    {home.upcoming.tickets.map((t) => (
                      <li key={`t${t.id}`}>
                        <TicketRow t={t} now={now} />
                      </li>
                    ))}
                    {home.upcoming.enquiries.map((e) => (
                      <li key={`e${e.id}`}>
                        <EnquiryTicket e={e} now={now} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="bk-trips__none">
                    <p>{home.next ? 'Nothing else coming up.' : 'Nothing coming up.'}</p>
                    <a className="bk-btn bk-btn--line" href="/book">
                      Find a bus
                    </a>
                  </div>
                )}
                {earlier ? (
                  <>
                    <h3 className="bk-trips__h">Earlier</h3>
                    <ul className="bk-trips__list">
                      {home.earlier.tickets.map((t) => (
                        <li key={`t${t.id}`}>
                          <TicketRow t={t} now={now} />
                        </li>
                      ))}
                      {home.earlier.enquiries.map((e) => (
                        <li key={`e${e.id}`}>
                          <EnquiryTicket e={e} now={now} />
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </>
            )}
          </section>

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
            <p className="bk-me__note">Our team uses these to reach you about your enquiries.</p>
          </section>
        </div>
      </main>

      <BookingFooter me={me} />
    </div>
  );
}
