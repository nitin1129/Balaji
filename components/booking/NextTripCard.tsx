import { STAGES } from '@/lib/domain/enquiry';
import { formatIstDate, formatIstTime, formatRupees } from '@/lib/format';
import type { MyTicket, NextTrip } from '@/lib/server/dashboards';

/* The top of My trips: the customer's next journey as a boarding card. A ticket shows where and
   when to board, the seats and the way to the ticket; an enquiry shows how far along it is. */

const until = (at: Date, now: Date) => {
  const min = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (min <= 0) return 'On the way';
  if (min < 60) return `Boards in ${min} min`;
  const h = Math.round(min / 60);
  if (h < 36) return `Boards in ${h} ${h === 1 ? 'hour' : 'hours'}`;
  return `Boards in ${Math.round(h / 24)} days`;
};

export default function NextTripCard({ next, now }: { next: NextTrip; now: Date }) {
  const t = next.kind === 'ticket' ? next.ticket : next.enquiry;
  const stageAt = next.kind === 'enquiry' ? STAGES.findIndex((s) => s.id === next.enquiry.status) : -1;
  return (
    <section className="bk-next" aria-labelledby="bk-next-title">
      <p className="bk-next__eyebrow">
        <span>{next.kind === 'ticket' ? 'Your next trip' : 'Your next enquiry'}</span>
        <span className="bk-next__soon">{until(t.boardAt, now)}</span>
      </p>
      <h2 className="bk-next__route" id="bk-next-title">
        {t.fromCity} <span aria-hidden="true">→</span>
        <span className="bk-visually-hidden"> to </span> {t.toCity}
      </h2>
      <dl className="bk-next__facts">
        <div>
          <dt>Boarding</dt>
          <dd>
            {formatIstDate(t.boardAt)}, {formatIstTime(t.boardAt)}
            {t.fromPoint ? <span className="bk-next__sub">{t.fromPoint}</span> : null}
          </dd>
        </div>
        <div>
          <dt>Drop</dt>
          <dd>
            {formatIstDate(t.dropAt) === formatIstDate(t.boardAt) ? formatIstTime(t.dropAt) : `${formatIstDate(t.dropAt)}, ${formatIstTime(t.dropAt)}`}
            {t.toPoint ? <span className="bk-next__sub">{t.toPoint}</span> : null}
          </dd>
        </div>
        <div>
          <dt>Bus</dt>
          <dd>{t.busName}</dd>
        </div>
        <div>
          <dt>{t.seats.length === 1 ? 'Seat' : 'Seats'}</dt>
          <dd>{t.seats.join(', ') || 'To be given'}</dd>
        </div>
      </dl>
      {next.kind === 'ticket' ? (
        <div className="bk-next__foot">
          <span className="bk-next__code">
            Ticket <strong>{next.ticket.code}</strong>, {formatRupees(next.ticket.totalPaise)}
          </span>
          <a className="bk-btn" href={`/t/${next.ticket.token}`}>
            Show ticket
          </a>
        </div>
      ) : (
        <div className="bk-next__foot">
          <ol className="bk-next__steps" aria-label="Where your enquiry stands">
            {STAGES.map((s, i) => (
              <li key={s.id} data-state={i < stageAt ? 'done' : i === stageAt ? 'now' : 'todo'}>
                <span className="bk-visually-hidden">{i < stageAt ? 'Done: ' : i === stageAt ? 'Now: ' : 'Next: '}</span>
                {s.title}
              </li>
            ))}
          </ol>
          <a className="bk-btn" href={`/account/enquiries/${next.enquiry.id}`}>
            Track enquiry
          </a>
        </div>
      )}
    </section>
  );
}

/** A ticket in the lists below: same ticket shape as an enquiry, opening the ticket page. */
export function TicketRow({ t, now }: { t: MyTicket; now: Date }) {
  const off = t.status === 'cancelled' || t.tripStatus === 'cancelled';
  const past = !off && t.dropAt.getTime() <= now.getTime();
  return (
    <a className={`bk-tk${off || past ? ' bk-tk--off' : ''}`} href={`/t/${t.token}`}>
      <div className="bk-tk__main">
        <p className="bk-tk__route">
          <span>{t.fromCity}</span>
          <span className="bk-tk__arrow" aria-hidden="true">
            →
          </span>
          <span className="bk-visually-hidden"> to </span>
          <span>{t.toCity}</span>
        </p>
        <p className="bk-tk__when">
          {formatIstDate(t.boardAt)}, {formatIstTime(t.boardAt)}
          {t.fromPoint ? ` from ${t.fromPoint}` : ''}
        </p>
        <p className="bk-tk__meta">
          {t.busName}, ticket {t.code}.
        </p>
        {t.tripStatus === 'cancelled' ? <p className="bk-tk__note">Cancelled by Bus Radio. This trip is not running.</p> : null}
        <ul className="bk-tk__seats" aria-label="Seats">
          {t.seats.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
      <div className="bk-tk__stub">
        <span className={`bk-stat bk-stat--${off ? 'off' : 'good'}`}>{off ? 'Cancelled' : past ? 'Travelled' : 'Ticket issued'}</span>
        <span className="bk-tk__total">{formatRupees(t.totalPaise)}</span>
        <span className="bk-tk__open" aria-hidden="true">
          Ticket
        </span>
      </div>
    </a>
  );
}
