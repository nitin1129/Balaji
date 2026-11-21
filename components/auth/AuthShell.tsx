import RouteArt from './RouteArt';
import Wordmark from './Wordmark';
import { BackIcon, LockIcon } from './icons';

/**
 * The sign-in and sign-up page: the brand panel (night, the wordmark, one line and the route
 * picture) on the left, the form card on the right. On phones the panel is a band above the card.
 */
export default function AuthShell({
  title,
  intro,
  children,
  footer,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const back = (
    <a className="auth-back" href="/">
      <BackIcon />
      Back to the radio
    </a>
  );

  return (
    <div className="auth">
      <aside className="auth-brand" aria-label="Bus Radio">
        <Wordmark tone="night" className="auth-brand__home" />
        {back}
        <p className="auth-brand__line">Book seats on Bus Radio buses</p>
        <RouteArt className="auth-brand__art" />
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
