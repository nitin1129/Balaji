import { heldLine, STATUS_CHIP } from '@/lib/domain/enquiry';
import { formatIstDate, formatIstDateTime, formatIstTime, formatRupees } from '@/lib/format';
import type { MyEnquiryCard } from '@/lib/server/enquiries';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One enquiry as a ticket: the trip on the left, a stub with where it stands on the right. */
export default function EnquiryTicket({ e, now }: { e: MyEnquiryCard; now: Date }) {
  const chip = STATUS_CHIP[e.status];
  const closed = e.status === 'cancelled' || e.status === 'expired';
  // a ticketed enquiry opens its ticket; the rest open where they stand
  const href = e.status === 'ticketed' && e.ticketPath ? e.ticketPath : `/account/enquiries/${e.id}`;
  return (
    <a className={`bk-tk${closed ? ' bk-tk--off' : ''}`} href={href}>
      <div className="bk-tk__main">
        <p className="bk-tk__route">
          <span>{e.fromCity}</span>
          <span className="bk-tk__arrow" aria-hidden="true">
            →
          </span>
          <span className="bk-visually-hidden"> to </span>
          <span>{e.toCity}</span>
        </p>
        <p className="bk-tk__when">
          {formatIstDate(e.boardAt)}, {formatIstTime(e.boardAt)} from {e.fromPoint}
        </p>
        <p className="bk-tk__meta">
          {e.busName}, {plural(e.passengerCount, 'passenger')}. Sent {formatIstDateTime(e.createdAt, now)}.
        </p>
        {e.tripStatus === 'cancelled' ? <p className="bk-tk__note">Cancelled by Bus Radio. This trip is not running.</p> : null}
        {e.status === 'seats_held' && e.heldUntil ? <p className="bk-tk__held">{heldLine(e.heldUntil, now, formatIstTime)}</p> : null}
        <ul className="bk-tk__seats" aria-label="Seats asked for">
          {e.seats.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
      <div className="bk-tk__stub">
        <span className={`bk-stat bk-stat--${chip.tone}`}>{chip.label}</span>
        <span className="bk-tk__total">
          {formatRupees(e.totalPaise)}
          {e.unpriced ? <span className="bk-tk__more">plus {e.unpriced === 1 ? '1 seat' : `${e.unpriced} seats`} with fare on request</span> : null}
          {e.provisional ? <span className="bk-tk__more">(if the conductor agrees)</span> : null}
        </span>
        <span className="bk-tk__open" aria-hidden="true">
          {e.status === 'ticketed' && e.ticketPath ? 'View ticket' : 'Track'}
        </span>
      </div>
    </a>
  );
}
