import { formatIstDate, formatIstTime } from '@/lib/format';
import type { CustomerNext } from '@/lib/server/customer';
import { ArrowIcon, TicketIcon, TrackIcon } from './icons';
import { StageChip, StageMeter } from './StageChip';

const until = (at: Date, now: Date) => {
  const min = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (min <= 0) return 'On the way';
  if (min < 60) return `Boards in ${min} min`;
  const h = Math.round(min / 60);
  if (h < 36) return `Boards in ${h} ${h === 1 ? 'hour' : 'hours'}`;
  return `Boards in ${Math.round(h / 24)} days`;
};

/** The customer's next journey in one band: route, boarding, where it stands and the one way on. */
export default function NextTripStrip({ next, now, headingLevel = 2 }: { next: NonNullable<CustomerNext>; now: Date; headingLevel?: 2 | 3 }) {
  const t = next.kind === 'ticket' ? next.ticket : next.enquiry;
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section className="bk-nextstrip" aria-labelledby="bk-nextstrip-title">
      <span className="bk-nextstrip__icon" aria-hidden="true">
        {next.kind === 'ticket' ? <TicketIcon /> : <TrackIcon />}
      </span>
      <div className="bk-nextstrip__main">
        <p className="bk-nextstrip__k">
          {next.kind === 'ticket' ? 'Your next trip' : 'Your next enquiry'}
          <span className="bk-nextstrip__soon">{until(t.boardAt, now)}</span>
        </p>
        <H className="bk-nextstrip__route" id="bk-nextstrip-title">
          {t.fromCity} to {t.toCity}
        </H>
        <p className="bk-nextstrip__when">
          {formatIstDate(t.boardAt)}, {formatIstTime(t.boardAt)}
          {t.fromPoint ? `, from ${t.fromPoint}` : ''}
        </p>
      </div>
      <div className="bk-nextstrip__state">
        {next.kind === 'ticket' ? (
          <span className="bk-chipst bk-chipst--good">Ticket issued</span>
        ) : (
          <>
            <StageChip stage={next.enquiry.stage} />
            <StageMeter stage={next.enquiry.stage} />
          </>
        )}
      </div>
      <a className="bk-btn bk-nextstrip__go" href={next.kind === 'ticket' ? `/t/${next.ticket.token}` : `/account/enquiries/${next.enquiry.id}`}>
        {next.kind === 'ticket' ? 'Show ticket' : 'Track enquiry'}
        <ArrowIcon />
      </a>
    </section>
  );
}
