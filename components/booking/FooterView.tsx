import Wordmark from '@/components/auth/Wordmark';
import { needHelp, type PublicSettings } from '@/lib/domain/settings';
import type { SessionUser } from '@/lib/roles';

/**
 * The foot of the booking pages: the wordmark, one line about us, the way back to the radio, and,
 * once the admin has set a phone or an email (Settings, Business details), "Need help?" with them as
 * links that call or write, the office address and the GSTIN.
 */
export default function FooterView({ me, settings }: { me: SessionUser | null; settings: PublicSettings }) {
  const help = needHelp(settings);
  return (
    <footer className="bk-foot">
      <div className="bk-foot__in">
        <div className="bk-foot__brand">
          <Wordmark tone="paper" className="bk-foot__wm" />
          <p className="bk-foot__line">Old songs on the radio, seats on our own buses.</p>
        </div>
        {help ? (
          <section className="bk-help" aria-labelledby="bk-help-title">
            <h2 className="bk-help__title" id="bk-help-title">
              Need help?
            </h2>
            <p className="bk-help__lead">{help.name} is here for your trip.</p>
            <ul className="bk-help__ways">
              {help.phone ? (
                <li>
                  <a className="bk-help__way" href={help.phone.href}>
                    <span className="bk-help__k">Call</span>
                    <span className="bk-help__v">{help.phone.text}</span>
                  </a>
                </li>
              ) : null}
              {help.email ? (
                <li>
                  <a className="bk-help__way" href={help.email.href}>
                    <span className="bk-help__k">Write</span>
                    <span className="bk-help__v">{help.email.text}</span>
                  </a>
                </li>
              ) : null}
            </ul>
            {help.address ? <p className="bk-help__addr">{help.address}</p> : null}
            {help.gstin ? <p className="bk-help__gst">GSTIN {help.gstin}</p> : null}
          </section>
        ) : null}
        <nav className="bk-foot__links" aria-label="More">
          <a href="/radio">Back to the radio</a>
          <a href="/book">Book a ticket</a>
          {me?.role === 'customer' ? <a href="/account/bookings">My bookings</a> : null}
          {me?.role === 'customer' ? <a href="/account/enquiries">Enquiries</a> : null}
          {me ? null : <a href="/login?next=%2Fbook">Log in</a>}
        </nav>
      </div>
    </footer>
  );
}
