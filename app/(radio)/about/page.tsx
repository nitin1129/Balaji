import type { Metadata } from 'next';
import { shareMetadata, siteUrls } from '@/lib/site-meta';
import PageShell from '@/components/pages/PageShell';

const ABOUT_DESCRIPTION = 'An old line bus driving through your own sky and weather, with old songs on board, free. And seats on our buses, booked from your phone.';

export function generateMetadata(): Metadata {
  return {
    title: 'About · Bus Radio',
    description: ABOUT_DESCRIPTION,
    ...shareMetadata({ title: 'About Bus Radio', description: ABOUT_DESCRIPTION, url: `${siteUrls().radio}/about` }),
  };
}

export default function AboutPage() {
  return (
    <PageShell kicker="Know more" title="Radio on the road">
      <p className="page__lead">
        Bus Radio is an old line bus that never stops driving, with the songs you grew up with playing on
        board. It is free, and there is nothing to sign up for.
      </p>
      <div className="facts">
        <section className="fact">
          <h2>Your language</h2>
          <p>The bus speaks the language of the state you are in: Tamil, Telugu, Malayalam, Kannada or Hindi, and English outside India. You can change it any time from the top right.</p>
        </section>
        <section className="fact">
          <h2>Songs and live radio</h2>
          <p>Hand-picked songs for each language, live radio stations, or any YouTube song you paste in. Music plays as sound only.</p>
        </section>
        <section className="fact">
          <h2>Your sky, your weather</h2>
          <p>The sky outside follows your own clock and your city&apos;s sunrise and sunset, and the weather where you are: rain, fog, a storm, or a clear starry night.</p>
        </section>
        <section className="fact">
          <h2>Tickets</h2>
          <p>Book a seat on our buses from your phone: see today’s and tomorrow’s buses, pick the seats you would like, pay by UPI and get your ticket on your phone. You can also share a Bus Radio ticket with a friend from the music bar.</p>
        </section>
      </div>
      <a className="page__cta" href="/book">Book a ticket</a>
      <section className="credits">
        <h2>Credits</h2>
        <p>Clouds from <a href="https://polyhaven.com">Poly Haven</a> sky panoramas (CC0).</p>
      </section>
    </PageShell>
  );
}
