import { formatIstDate, formatIstTime, formatRupees } from '@/lib/format';
import { tierWords } from '@/lib/domain/refunds';
import type { SessionUser } from '@/lib/roles';
import { myCancellable } from '@/lib/server/cancellations';
import { getSettings } from '@/lib/server/settings';
import CancelBooking from './CancelBooking';
import '@/styles/booking/cancel.css';

/* My trips: the tickets still ahead that can be cancelled, each with what it gives back, and the
   cancellations already asked with where they stand. Hidden when there are none. */

const WORDS = {
  requested: 'Cancellation asked',
  approved: 'Cancelled, refund on its way',
  refunded: 'Cancelled, refund paid',
  declined: 'Cancellation declined',
} as const;

export default async function MyTripsCancel({ me }: { me: SessionUser }) {
  const now = new Date();
  const [list, rules] = await Promise.all([myCancellable(me.id, now), getSettings()]);
  if (list.length === 0) return null;
  return (
    <section className="bk-panel bk-mycx" aria-labelledby="bk-mycx-title">
      <h2 className="bk-panel__title" id="bk-mycx-title">
        Cancel a ticket
      </h2>
      <p className="bk-mycx__intro">Refunds go by how long before boarding you cancel, paid back by UPI once our team approves.</p>
      <ul className="bk-mycx__list">
        {list.map((t) => (
          <li key={t.bookingId} className="bk-mycx__row">
            <p className="bk-mycx__what">
              <a href={`/t/${t.token}`}>
                {t.fromCity} to {t.toCity}
              </a>
              <span>
                {formatIstDate(t.boardAt)}, {formatIstTime(t.boardAt)}. Ticket {t.code}, {formatRupees(t.totalPaise)}
              </span>
            </p>
            {t.cancellation && t.cancellation.status !== 'declined' ? (
              <p className="bk-mycx__state">
                {WORDS[t.cancellation.status]}
                {t.cancellation.refundPaise > 0 ? `: ${formatRupees(t.cancellation.refundPaise)}` : ''}
              </p>
            ) : t.cancellation?.status === 'declined' ? (
              <p className="bk-mycx__state">
                {WORDS.declined}
                {t.cancellation.decisionNote ? `: ${t.cancellation.decisionNote}` : ''}
              </p>
            ) : (
              <CancelBooking
                bookingId={t.bookingId}
                code={t.code}
                refundPaise={t.preview.refundPaise}
                percent={t.preview.percent}
                because={`you cancel ${tierWords(t.preview.hoursBefore, t.preview.percent, rules.cancellationTiers)}`}
                compact
              />
            )}
            {!t.cancellation ? <p className="bk-mycx__back">{t.preview.refundPaise > 0 ? `${formatRupees(t.preview.refundPaise)} back if you cancel now` : 'Nothing back if you cancel now'}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
