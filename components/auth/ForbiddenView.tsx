import BusShape from './BusShape';
import SignOutButton from './SignOutButton';
import Wordmark from './Wordmark';
import { ROLE_AUDIENCE, ROLE_LABEL, homeFor, isStaffRole, roleForPath } from '@/lib/roles';
import { currentPath, currentUser } from '@/lib/server/guard';

/** The bus held at a barrier: the 403 picture. */
function StopArt() {
  return (
    <svg className="auth-stop__art" viewBox="0 0 260 84" aria-hidden="true" focusable="false">
      <line className="auth-stop-road" x1="4" y1="82" x2="256" y2="82" />
      <g transform="translate(20 18)">
        <g className="auth-stop-bus">
          <BusShape />
        </g>
      </g>
      <rect className="auth-stop-post" x="176" y="40" width="4" height="42" rx="1" />
      <rect className="auth-stop-post" x="246" y="40" width="4" height="42" rx="1" />
      <rect className="auth-stop-bar" x="170" y="36" width="86" height="12" rx="3" />
      <rect className="auth-stop-stripe" x="186" y="36" width="10" height="12" transform="skewX(-30)" />
      <rect className="auth-stop-stripe" x="214" y="36" width="10" height="12" transform="skewX(-30)" />
      <rect className="auth-stop-stripe" x="242" y="36" width="10" height="12" transform="skewX(-30)" />
    </svg>
  );
}

/**
 * Shown by requireRole() when someone signed in reaches a page meant for another role.
 * Says whose page it is, who they are signed in as, and gives two ways out.
 */
export default async function ForbiddenView() {
  const [path, me] = await Promise.all([currentPath(), currentUser()]);
  const role = path ? roleForPath(path) : null;
  const heading = role ? `This page is for ${ROLE_AUDIENCE[role]}` : 'This page is for other accounts';

  let text = 'Sign in with an account that has access.';
  if (me) {
    text = isStaffRole(me.role)
      ? `You’re signed in as ${me.name} (${ROLE_LABEL[me.role]}). If you need this page, ask the admin.`
      : `You’re signed in as ${me.name}, with a ${ROLE_LABEL[me.role]} account.`;
  }
  const homeLabel = me?.role === 'customer' ? 'Go to booking' : 'Go to your page';

  return (
    <div className="auth-page">
      <header className="auth-page__top">
        <Wordmark tone="paper" />
      </header>
      <main className="auth-page__main">
        <section className="auth-stop" aria-labelledby="forbidden-title">
          <StopArt />
          <p className="auth-stop__code">Error 403</p>
          <h1 className="auth-card__title" id="forbidden-title">
            {heading}
          </h1>
          <p className="auth-stop__text">{text}</p>
          <div className="auth-actions">
            {me ? (
              <a className="auth-btn auth-btn--go" href={homeFor(me.role)}>
                {homeLabel}
              </a>
            ) : (
              <a className="auth-btn auth-btn--go" href="/login">
                Sign in
              </a>
            )}
            {me ? <SignOutButton label="Sign in as someone else" /> : null}
          </div>
        </section>
      </main>
    </div>
  );
}
