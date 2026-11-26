import type { Metadata } from 'next';
import LostPage from '@/components/booking/LostPage';
import { TicketIcon } from '@/components/booking/icons';
import { getPublicSettings } from '@/lib/server/settings';

export const metadata: Metadata = { title: 'No ticket · Bus Radio', referrer: 'no-referrer' };

/**
 * A /t/ link that opens no ticket: made up, mistyped, cut short, or a booking that was never paid
 * (held, let go, run out). One answer for all of them, a 404, so trying links tells nobody anything.
 */
export default async function NoTicket() {
  const settings = await getPublicSettings().catch(() => undefined);
  return (
    <LostPage
      me={undefined}
      settings={settings}
      icon={<TicketIcon />}
      title="No ticket here"
      text="This link does not open a ticket. Check it was copied in full, or ask whoever sent it. A booking becomes a ticket once it is paid."
    >
      <a className="bk-btn" href="/book">
        Search for a bus
      </a>
    </LostPage>
  );
}
