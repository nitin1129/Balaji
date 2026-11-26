import type { SessionUser } from '@/lib/roles';
import BookingFooter from './BookingFooter';
import BookingHeader from './BookingHeader';

/**
 * A customer page's frame: the night band with the main places and the page's own heading (and a
 * line under it, and its actions), then the page on paper, then the footer. One shape for My
 * bookings, Enquiries, Chats, Account and an enquiry's tracking page, so each is found the same way.
 */
export default function AccountShell({
  me,
  here,
  title,
  sub,
  actions,
  back = null,
  wide = false,
  className = '',
  children,
}: {
  me: SessionUser;
  here: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string } | null;
  /** The chat's two panes use the full width. */
  wide?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`bk bk--acct ${className}`.trim()}>
      <div className="bk-night bk-night--head">
        <BookingHeader me={me} here={here} back={back} />
        <div className={`bk-ph${wide ? ' bk-ph--wide' : ''}`}>
          <div className="bk-ph__text">
            <h1 className="bk-ph__title">{title}</h1>
            {sub ? <p className="bk-ph__sub">{sub}</p> : null}
          </div>
          {actions ? <div className="bk-ph__acts">{actions}</div> : null}
        </div>
      </div>
      <main className={`bk-am${wide ? ' bk-am--wide' : ''}`}>{children}</main>
      <BookingFooter me={me} />
    </div>
  );
}
