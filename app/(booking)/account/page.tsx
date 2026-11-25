import type { Metadata } from 'next';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import { MailIcon, PhoneIcon, TicketIcon, UserIcon } from '@/components/booking/icons';
import EnquiryTicket from '@/components/booking/EnquiryTicket';
import { formatPhone } from '@/lib/format';
import { listMyEnquiries, type MyEnquiryCard } from '@/lib/server/enquiries';
import { requireRole } from '@/lib/server/guard';
import { getCustomerProfile } from '@/lib/server/users';

export const metadata: Metadata = { title: 'My trips · Bus Radio', robots: { index: false } };

/** A customer's own page: their enquiries, newest first, and their details. */
export default async function AccountPage() {
  const me = await requireRole('customer');
  // requireRole has just read this person as an active customer; fall back to the session's name
  const [found, list] = await Promise.all([getCustomerProfile(me.id), listMyEnquiries(me.id)]);
  const profile = found ?? { name: me.name, phone: null, email: null };
  const now = new Date();
  // still to come and still open first; the rest (gone, cancelled, closed, or the trip cancelled) under Earlier
  const isOpen = (e: MyEnquiryCard) =>
    e.status !== 'cancelled' && e.status !== 'expired' && e.tripStatus !== 'cancelled' && e.boardAt.getTime() > now.getTime();
  const open = list.filter(isOpen);
  const earlier = list.filter((e) => !isOpen(e));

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
        <h1 className="bk-acct__title">My trips</h1>

        <div className="bk-acct__grid">
          <section className={list.length ? 'bk-trips' : 'bk-panel bk-trips'} aria-labelledby="bk-trips-title">
            <h2 className="bk-panel__title" id="bk-trips-title">
              Your trips
            </h2>
            {list.length === 0 ? (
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
            ) : (
              <>
                {open.length ? (
                  <ul className="bk-trips__list">
                    {open.map((e) => (
                      <li key={e.id}>
                        <EnquiryTicket e={e} now={now} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="bk-trips__none">
                    Nothing coming up. <a href="/book">Find a bus</a>
                  </p>
                )}
                {earlier.length ? (
                  <>
                    <h3 className="bk-trips__h">Earlier</h3>
                    <ul className="bk-trips__list">
                      {earlier.map((e) => (
                        <li key={e.id}>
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
