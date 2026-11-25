import BookingFooter from './BookingFooter';
import BookingHeader from './BookingHeader';
import type { SessionUser } from '@/lib/roles';

/**
 * The booking pages' not-found and error pages: the night band with the header, then one panel
 * saying what happened and the ways on (My trips, a new search, or Try again). `me` is undefined when
 * the page cannot know who is signed in (the error page runs in the browser): the header then shows
 * no account links rather than a wrong "Log in".
 */
export default function LostPage({
  me,
  icon,
  title,
  text,
  children,
}: {
  me: SessionUser | null | undefined;
  icon: React.ReactNode;
  title: string;
  text: string;
  /** The actions: links and buttons, the first one the main way on. */
  children: React.ReactNode;
}) {
  return (
    <div className="bk bk--account">
      <div className="bk-night bk-night--short">
        <BookingHeader me={me ?? null} account={me !== undefined} here="/book" back={{ href: '/book', label: 'Booking' }} />
      </div>
      <main className="bk-lost">
        <section className="bk-panel bk-empty bk-lost__card" aria-labelledby="bk-lost-title">
          <span className="bk-empty__icon" aria-hidden="true">
            {icon}
          </span>
          <h1 className="bk-lost__title" id="bk-lost-title">
            {title}
          </h1>
          <p className="bk-empty__text">{text}</p>
          <div className="bk-lost__ways">{children}</div>
        </section>
      </main>
      <BookingFooter me={me ?? null} />
    </div>
  );
}
