import type { Metadata } from 'next';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import { BackIcon } from '@/components/auth/icons';
import { MailIcon, PhoneIcon, TicketIcon, UserIcon } from '@/components/booking/icons';
import { formatPhone } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { getCustomerProfile } from '@/lib/server/users';

export const metadata: Metadata = { title: 'My trips · Bus Radio', robots: { index: false } };

/** A customer's own page: their trips (none yet: enquiries come with search) and their details. */
export default async function AccountPage() {
  const me = await requireRole('customer');
  // requireRole has just read this person as an active customer; fall back to the session's name
  const profile = (await getCustomerProfile(me.id)) ?? { name: me.name, phone: null, email: null };

  const details = [
    { Icon: UserIcon, label: 'Name', value: profile.name },
    { Icon: PhoneIcon, label: 'Phone', value: profile.phone ? formatPhone(profile.phone) : null },
    { Icon: MailIcon, label: 'Email', value: profile.email },
  ];

  return (
    <div className="bk bk--account">
      <div className="bk-night bk-night--short">
        <BookingHeader me={me} here="/account" />
      </div>

      <main className="bk-acct">
        <a className="bk-acct__back" href="/book">
          <BackIcon />
          Booking
        </a>
        <h1 className="bk-acct__title">My trips</h1>

        <div className="bk-acct__grid">
          <section className="bk-panel bk-trips" aria-labelledby="bk-trips-title">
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
