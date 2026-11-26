'use client';

import { TicketIcon, type IconProps } from '@/components/icons';
import { formatRupees } from '@/lib/format';
import Button from '../Button';
import { CopyButton } from '../pay/PayButton';
import { toast } from '../Toast';

/* The desk's last screen: the ticket just issued, with its QR code big enough to scan off the
   phone's screen, so the conductor can show it to the passenger there and then; Share sends the
   link (the phone's own share sheet, WhatsApp where there is none). */

/** Share: a box with an arrow out of it, drawn like the other staff icons. */
function ShareIcon({ className = '', ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={`st-icon ${className}`.trim()} {...rest}>
      <path d="M10 12.5V3M6.75 6.25 10 3l3.25 3.25" />
      <path d="M7 9H5.5a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-5A1.5 1.5 0 0 0 14.5 9H13" />
    </svg>
  );
}

export type IssuedTicket = { bookingId: number; code: string; ticketToken: string; ticketUrl: string; qr: string; seats: string[]; totalPaise: number; cash: boolean };

export default function TicketShown({ ticket, partWords, bookingHref }: { ticket: IssuedTicket; partWords: string; bookingHref: (id: number) => string }) {
  async function share() {
    const text = `Bus Radio ticket ${ticket.code}, ${ticket.seats.join(', ')}, ${partWords}: ${ticket.ticketUrl}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Ticket ${ticket.code}`, text, url: ticket.ticketUrl });
        return;
      } catch (error) {
        // the person closed the share sheet: nothing more to do
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    const opened = window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    if (!opened) toast('Could not open WhatsApp. Copy the link instead.', 'info');
  }

  return (
    <div className="dk-ticket">
      <div className="dk-ticket__top">
        <p className="dk-ticket__code">{ticket.code}</p>
        <p className="dk-ticket__meta">
          {ticket.seats.join(', ')}, {partWords}
        </p>
        <p className="dk-ticket__paid">
          {formatRupees(ticket.totalPaise)} {ticket.cash ? 'paid in cash' : 'paid by UPI'}
        </p>
      </div>
      {ticket.qr ? <span className="dk-ticket__qr" dangerouslySetInnerHTML={{ __html: ticket.qr }} /> : null}
      <p className="dk-ticket__hint">Show this to the passenger to scan, or share the link.</p>
      <div className="dk-ticket__acts">
        <Button variant="secondary" icon={ShareIcon} onClick={share}>
          Share ticket
        </Button>
        <span className="dk-ticket__copy">
          <CopyButton text={ticket.ticketUrl} label="ticket link" />
        </span>
      </div>
      <div className="dk-ticket__more">
        <Button variant="ghost" size="sm" icon={TicketIcon} href={`/t/${ticket.ticketToken}?new=1`}>
          Open ticket
        </Button>
        <Button variant="ghost" size="sm" href={bookingHref(ticket.bookingId)}>
          Open booking
        </Button>
      </div>
    </div>
  );
}
