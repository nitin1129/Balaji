import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import BookingHeader from '@/components/booking/BookingHeader';
import ShareTicket from '@/components/booking/ShareTicket';
import TicketCancelBox from '@/components/booking/TicketCancelBox';
import TicketCard from '@/components/booking/TicketCard';
import TicketPrint from '@/components/booking/TicketPrint';
import { CheckIcon } from '@/components/booking/icons';
import { needHelp } from '@/lib/domain/settings';
import { qrSvg } from '@/lib/server/qr';
import { getPublicSettings } from '@/lib/server/settings';
import { getTicket, ticketUrl } from '@/lib/server/tickets';

/* A ticket, opened by its link alone: no sign-in, so the link is the secret. Search engines are told
   to keep out, the address is never sent on to another site, and the page is rendered fresh for
   every request and never stored (a dynamic page: Next answers it with Cache-Control no-store). A
   link that is not a ticket (a hold, a hold let go or run out, a mistyped or made-up link, a booking
   code) is the same 404, so nothing can be learned by trying. */

export const metadata: Metadata = {
  title: 'Your bus ticket · Bus Radio',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
};

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ new?: string | string[] }> };

export default async function TicketPage({ params, searchParams }: Props) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const [ticket, settings] = await Promise.all([getTicket(token), getPublicSettings()]);
  if (!ticket) notFound();

  const url = ticketUrl(token);
  const cancelled = ticket.status === 'cancelled';
  const fresh = sp.new === '1' && !cancelled;
  const help = needHelp(settings);
  const qr = cancelled ? '' : qrSvg(url, { title: `QR code for ticket ${ticket.code}`, margin: 4 });

  return (
    <div className="bk bk-night bk-tp">
      <div className="bk-tp__top">
        <BookingHeader me={null} account={false} here={`/t/${token}`} back={{ href: '/book', label: 'Book a bus' }} />
      </div>
      <main className="bk-tp__main">
        {fresh ? (
          <p className="bk-tp__issued" role="status">
            <CheckIcon />
            Ticket issued. Share it with the passenger, or print it.
          </p>
        ) : null}
        <TicketPrint fresh={fresh}>
          <TicketCard
            ticket={ticket}
            qr={qr}
            now={new Date()}
            business={{ name: settings.businessName, phone: help?.phone ?? null, email: help?.email ?? null, gstin: settings.gstin }}
          />
        </TicketPrint>
        {cancelled ? null : <ShareTicket url={url} code={ticket.code} business={settings.businessName} />}
        <TicketCancelBox token={token} code={ticket.code} />
      </main>
    </div>
  );
}
