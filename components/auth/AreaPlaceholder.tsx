import SignOutButton from './SignOutButton';
import Wordmark from './Wordmark';
import { ROLE_LABEL, type SessionUser } from '@/lib/roles';

/** Stands in for a signed-in area until its own screens are built: who is signed in, and sign out. */
export default function AreaPlaceholder({ me, title, text }: { me: SessionUser; title: string; text: string }) {
  return (
    <div className="auth-page area">
      <header className="auth-page__top">
        <Wordmark tone="paper" />
        <div className="area-who">
          <span className="area-who__name">
            Signed in as <strong>{me.name}</strong> ({ROLE_LABEL[me.role]})
          </span>
          <SignOutButton />
        </div>
      </header>
      <main className="auth-page__main">
        <section className="auth-stop" aria-labelledby="area-title">
          <h1 className="auth-card__title" id="area-title">
            {title}
          </h1>
          <p className="auth-stop__text">{text}</p>
        </section>
      </main>
    </div>
  );
}
