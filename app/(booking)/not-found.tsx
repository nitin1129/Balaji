import type { Metadata } from 'next';
import LostPage from '@/components/booking/LostPage';
import { TicketIcon } from '@/components/booking/icons';
import { currentUser } from '@/lib/server/guard';
import { getPublicSettings } from '@/lib/server/settings';

// Next adds the noindex itself to every not-found answer
export const metadata: Metadata = { title: 'Page not found · Bus Radio' };

/**
 * A booking address with nothing there: a trip or enquiry that does not exist (or is someone
 * else's), or a mistyped link. Next answers it with a 404 and noindex.
 */
export default async function BookingNotFound() {
  // a database outage must not turn the 404 into the error page: show it signed out instead
  const me = await currentUser().catch(() => null);
  const settings = await getPublicSettings().catch(() => undefined);
  return (
    <LostPage
      me={me}
      settings={settings}
      icon={<TicketIcon />}
      title="We could not find that page"
      text={
        me?.role === 'customer'
          ? 'The link may be old or mistyped. Your enquiries are all under Enquiries, your tickets under My bookings.'
          : 'The link may be old or mistyped. Search for a bus to start again.'
      }
    >
      {me?.role === 'customer' ? (
        <>
          <a className="bk-btn" href="/account/enquiries">
            Open Enquiries
          </a>
          <a className="bk-btn bk-btn--line" href="/book">
            Search for a bus
          </a>
        </>
      ) : (
        <a className="bk-btn" href="/book">
          Search for a bus
        </a>
      )}
    </LostPage>
  );
}
