import type { Metadata } from 'next';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import EnquiryCall, { FIND_ID } from '@/components/booking/EnquiryCall';
import HeroArt from '@/components/booking/HeroArt';
import HowItWorks from '@/components/booking/HowItWorks';
import SearchShell from '@/components/booking/SearchShell';
import { BusIcon, LiveIcon, PhoneQrIcon } from '@/components/booking/icons';
import NoticeBanner from '@/components/booking/NoticeBanner';
import { addDays } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import { getPublicSettings } from '@/lib/server/settings';
import { currentUser } from '@/lib/server/guard';
import { listCities } from '@/lib/server/search';

export const metadata: Metadata = {
  title: 'Book a bus ticket · Bus Radio',
  description: 'Search our buses, pick your seats and send an enquiry. Pay by UPI and get your ticket on your phone.',
};

const TRUST = [
  {
    Icon: BusIcon,
    title: 'Our own buses, our own crew',
    text: 'Every bus here is ours, run by our own conductors and staff.',
  },
  {
    Icon: LiveIcon,
    title: 'Live seats from the conductor',
    text: 'Seats are checked with the bus conductor before they are held for you.',
  },
  {
    Icon: PhoneQrIcon,
    title: 'Pay by UPI, ticket on your phone',
    text: 'Pay from the QR we send. Show the ticket on your phone when you board.',
  },
] as const;

/** The booking section's front page: search, how it works, why trust us, and the enquiry path. */
export default async function BookPage() {
  const [me, cities, site] = await Promise.all([currentUser(), listCities(), getPublicSettings()]);
  const today = istDateKey(new Date());
  const firstName = me?.name.trim().split(/\s+/)[0];

  return (
    <div className="bk">
      <div className="bk-night">
        <BookingHeader me={me} here="/book" />
        <section className="bk-hero" aria-labelledby="bk-hero-title">
          <div className="bk-hero__text">
            {firstName ? <p className="bk-hero__hello">Hello, {firstName}</p> : null}
            <h1 className="bk-hero__title" id="bk-hero-title">
              Book your seat on our buses
            </h1>
            <p className="bk-hero__sub">
              Search a route, pick your seats and send an enquiry. We hold the seats and send the ticket to your
              phone.
            </p>
          </div>
          <HeroArt className="bk-hero__art" />
        </section>
      </div>

      <main className="bk-main">
        <div className="bk-search-slot" id={FIND_ID}>
          <NoticeBanner settings={site} className="bk-notice--book" />
          <SearchShell today={today} lastDate={addDays(today, site.bookAheadDays)} cities={cities} />
        </div>

        <HowItWorks />

        <section className="bk-trust" aria-labelledby="bk-trust-title">
          <h2 className="sr-only" id="bk-trust-title">
            Why book with us
          </h2>
          <ul className="bk-trust__list">
            {TRUST.map(({ Icon, title, text }) => (
              <li className="bk-trust__item" key={title}>
                <Icon className="bk-trust__icon" />
                <div>
                  <h3 className="bk-trust__title">{title}</h3>
                  <p className="bk-trust__text">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="bk-ticket" aria-labelledby="bk-enquiry-title">
          <div className="bk-ticket__main">
            <h2 className="bk-h2" id="bk-enquiry-title">
              Send an enquiry
            </h2>
            <p className="bk-ticket__text">
              Tell us your trip and how many seats you need. An agent checks with the bus conductor, holds your seats
              and sends you a UPI QR to pay.
            </p>
          </div>
          <div className="bk-ticket__stub">
            <p className="bk-ticket__small">Find your bus, pick seats, then send the enquiry from the seat map.</p>
            <EnquiryCall />
          </div>
        </section>
      </main>

      <BookingFooter me={me} />
    </div>
  );
}
