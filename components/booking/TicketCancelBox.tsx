import { formatIstDate, formatRupees } from '@/lib/format';
import { tierWords } from '@/lib/domain/refunds';
import { ticketCancellation } from '@/lib/server/cancellations';
import { currentUser } from '@/lib/server/guard';
import { getSettings } from '@/lib/server/settings';
import CancelBooking from './CancelBooking';
import '@/styles/booking/cancel.css';

/* Under a ticket: where its cancellation stands (asked, approved with the refund on its way, refunded,
   declined), or, for its owner signed in, "Cancel this ticket". Anyone else with the link only sees
   how to cancel: sign in to the account it was booked for. */

export default async function TicketCancelBox({ token, code }: { token: string; code: string }) {
  const viewer = await currentUser();
  const now = new Date();
  const [info, rules] = await Promise.all([ticketCancellation(token, viewer, now), getSettings()]);
  if (!info) return null;
  const c = info.cancellation;

  let line: string | null = null;
  if (c?.status === 'requested') line = `You asked to cancel on ${formatIstDate(c.requestedAt)}. ${c.refundPaise > 0 ? `${formatRupees(c.refundPaise)} (${c.percent} %) comes back` : 'Nothing comes back'} once our team approves it.`;
  else if (c?.status === 'approved') line = `Cancelled. Your refund of ${formatRupees(c.refundPaise)} is on its way by UPI.`;
  else if (c?.status === 'refunded') line = c.refundPaise > 0 ? `Cancelled. Refund of ${formatRupees(c.refundPaise)} paid${c.refundedAt ? ` on ${formatIstDate(c.refundedAt)}` : ''}.` : 'Cancelled. No refund was due.';
  else if (c?.status === 'declined') line = `We could not cancel this ticket${c.decisionNote ? `: ${c.decisionNote}` : '.'} It is still valid.`;
  else if (info.status === 'cancelled') line = 'This ticket was cancelled.';

  const p = info.preview;
  return (
    <section className="bk-cbox" aria-label="Cancelling this ticket">
      {line ? <p className="bk-cbox__line">{line}</p> : null}
      {p?.allowed ? (
        <CancelBooking bookingId={info.bookingId} code={code} refundPaise={p.refundPaise} percent={p.percent} because={`you cancel ${tierWords(p.hoursBefore, p.percent, rules.cancellationTiers)}`} />
      ) : null}
      {!viewer && info.status === 'confirmed' && !c ? (
        <p className="bk-cbox__line bk-cbox__line--quiet">
          Need to cancel? <a href={`/login?next=${encodeURIComponent(`/t/${token}`)}`}>Sign in</a> to the account this ticket was booked for.
        </p>
      ) : null}
    </section>
  );
}
