import { ChatIcon, PhoneIcon, SearchIcon, SeatIcon, ShieldIcon, TrackIcon } from '@/components/booking/icons';
import RouteArt from './RouteArt';
import Wordmark from './Wordmark';
import { BackIcon, LockIcon } from './icons';

/** What a customer account is for, on the brand panel. */
const CAN_DO = [
  { Icon: SearchIcon, text: 'See every bus today and tomorrow, or search any date' },
  { Icon: SeatIcon, text: 'Pick the seats you would like on the seat map' },
  { Icon: TrackIcon, text: 'Track each enquiry, from received to ticket issued' },
  { Icon: ChatIcon, text: 'Chat with our ticket team or your agent' },
] as const;

/**
 * The sign-in and sign-up page: the brand panel (night, the wordmark, what an account is for, the
 * route picture, who we are and the number to call) on the left, the form card on the right. On
 * phones the panel is a short band above the card: wordmark, one line and the road.
 */
export default function AuthShell({
  title,
  intro,
  children,
  footer,
  support = null,
  audience = 'customer',
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  /** The ticket team's number from Settings, when the admin has set one. */
  support?: { href: string; text: string } | null;
  /** The agents' sign-up says what an agent account is for instead. */
  audience?: 'customer' | 'agent';
}) {
  const back = (
    <a className="auth-back" href="/radio">
      <BackIcon />
      Back to the radio
    </a>
  );

  return (
    <div className="auth">
      <aside className="auth-brand" aria-label="Bus Radio">
        <Wordmark tone="night" className="auth-brand__home" />
        {back}
        <p className="auth-brand__line">{audience === 'agent' ? 'Sell seats on our buses in your city' : 'Your seat on our buses, booked from your phone'}</p>
        {/* the bus pulling in: the panel's picture, as it always was */}
        <RouteArt className="auth-brand__art" />
        {audience === 'customer' ? (
          <ul className="auth-brand__can" style={{ listStyle: 'none' }}>
            {CAN_DO.map(({ Icon, text }) => (
              <li key={text}>
                <Icon className="auth-brand__ico" size={20} />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="auth-brand__trust">
          <p>
            <ShieldIcon className="auth-brand__ico" size={18} />
            <span>Our own buses and crew. Pay by UPI only, ticket on your phone.</span>
          </p>
          {support ? (
            <a className="auth-brand__call" href={support.href}>
              <PhoneIcon className="auth-brand__ico" size={18} />
              Ticket team {support.text}
            </a>
          ) : null}
        </div>
        <p className="auth-brand__foot">
          <LockIcon />
          Staff access only through your admin
        </p>
      </aside>

      <main className="auth-main">
        <div className="auth-top">{back}</div>
        <div className="auth-center">
          <section className="auth-card" aria-labelledby="auth-title">
            <h1 className="auth-card__title" id="auth-title">
              {title}
            </h1>
            <p className="auth-card__intro">{intro}</p>
            <div className="auth-card__body">{children}</div>
            <div className="auth-alt">{footer}</div>
          </section>
        </div>
      </main>
    </div>
  );
}
