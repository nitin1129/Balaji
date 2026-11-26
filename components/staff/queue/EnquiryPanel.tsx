import { PhoneIcon, SeatIcon, TicketIcon } from '@/components/icons';
import { GENDERS } from '@/lib/domain/enquiry';
import { busLabel, formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import type { EnquiryDetail } from '@/lib/server/enquiry-desk';
import type { QueueItem } from '@/lib/server/enquiry-queue';
import Badge from '../Badge';
import Button from '../Button';
import PageHeader from '../PageHeader';
import ClaimButton from './ClaimButton';
import ReleaseButton from './ReleaseButton';
import { waitingWords } from './QueueList';

/* One enquiry for the ticket team: the trip and the part asked for, the seats with the quoted fares,
   the passengers, the phone to call, what has happened so far, and the one next step: pick it up,
   hold these seats (the trip desk, filled in, everything editable), open the booking, or the ticket. */

const CLASS_WORDS = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;
const genderWord = (g: string) => (GENDERS.find((x) => x.id === g)?.label ?? g).toLowerCase();
const telOf = (phone: string) => (/^\d{10}$/.test(phone) ? `tel:+91${phone}` : `tel:${phone}`);

const EVENT_WORDS: Record<string, string> = {
  sent: 'Enquiry sent',
  claimed: 'Picked up',
  seats_held: 'Seats held',
  hold_expired: 'Hold ran out',
  hold_released: 'Seats let go',
  payment_check: 'Payment sent for checking',
  ticketed: 'Ticket issued',
  cancelled: 'Cancelled',
  expired: 'Closed',
  released: 'Let go, back in the queue',
  taken_back: 'Taken back from the agent',
  to_team: 'Moved to the team queue',
};

const STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  sent: { label: 'New', tone: 'warning' },
  claimed: { label: 'Picked up', tone: 'info' },
  seats_held: { label: 'Seats held', tone: 'info' },
  payment_check: { label: 'Payment check', tone: 'info' },
  ticketed: { label: 'Ticketed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  expired: { label: 'Closed', tone: 'neutral' },
};

export default function EnquiryPanel({ e, q, me, base, now }: { e: EnquiryDetail; q?: QueueItem | null; me: SessionUser; base: string; now: Date }) {
  const status = STATUS[e.status] ?? { label: e.status, tone: 'neutral' as const };
  const mine = e.claimedBy?.id === me.id;
  const byAgent = q?.handler?.role === 'agent';
  const withAgents = !e.claimedBy && q?.side === 'agents';
  // agents never hold: the trip's conductor holds for them
  const canHold = e.status === 'claimed' && (mine || me.role === 'admin') && !e.gone && !byAgent;
  const canRelease = e.status === 'claimed' && !e.gone && (mine || me.role === 'admin');
  const label = `${e.customerName}, ${e.fromCity} to ${e.toCity}`;

  let next: React.ReactNode = null;
  if (e.gone && e.status !== 'ticketed') next = <p className="qu-next__note">The bus has left the boarding stop. Nothing more can be sold on this enquiry.</p>;
  else if (e.status === 'sent' && withAgents && me.role !== 'admin')
    next = <p className="qu-next__note">The agents have this one until {formatIstTime(q!.teamAt)}. It comes to the team then if nobody picks it up.</p>;
  else if (e.status === 'sent') next = <ClaimButton id={e.id} label={label} primary />;
  else if (canHold)
    next = (
      <Button variant="primary" icon={SeatIcon} href={`${base}/trips/${e.tripId}?enquiry=${e.id}`}>
        Hold these seats
      </Button>
    );
  else if (e.status === 'claimed')
    next = <p className="qu-next__note">{byAgent ? `Agent ${e.claimedBy?.name ?? ''} has this. The trip’s conductor holds the seats for them.` : `${e.claimedBy?.name ?? 'Someone'} has picked this up.`}</p>;
  else if ((e.status === 'seats_held' || e.status === 'payment_check') && e.booking)
    next = (
      <Button variant="primary" href={`${base}/bookings/${e.booking.id}`}>
        Open booking {e.booking.code}
      </Button>
    );
  else if (e.status === 'ticketed' && e.booking)
    next = (
      <Button variant="primary" icon={TicketIcon} href={`/t/${e.booking.ticketToken}`}>
        Open ticket
      </Button>
    );

  return (
    <div className="sf-page qu-page">
      <PageHeader
        title={`${e.fromCity} to ${e.toCity}`}
        description={
          <>
            {e.customerName}, {formatIstDate(e.boardAt)} at {formatIstTime(e.boardAt)} <Badge tone={status.tone}>{status.label}</Badge>
            {e.urgent && !e.gone ? (
              <>
                {' '}
                <Badge tone="warning">Boards soon</Badge>
              </>
            ) : null}
          </>
        }
      />

      <section className="qu-next" aria-label="Next step">
        <div className="qu-next__text">
          <p className="qu-next__who">
            {e.claimedBy
              ? mine
                ? 'You have this enquiry.'
                : `${byAgent ? 'Agent ' : ''}${e.claimedBy.name} has this enquiry.`
              : withAgents
                ? `With the ${e.fromCity} and ${e.toCity} agents until ${formatIstTime(q!.teamAt)}.`
                : `Nobody has picked this up. ${waitingWords(e.createdAt, now)}.`}
          </p>
          {e.booking && e.booking.status === 'held' && e.booking.holdExpiresAt ? (
            <p className="qu-next__sub">
              {e.booking.code} holds the seats until {formatIstTime(e.booking.holdExpiresAt)}.
            </p>
          ) : null}
        </div>
        <div className="qu-next__act">
          {next}
          {canRelease ? <ReleaseButton id={e.id} takeBack={byAgent && !mine} /> : null}
        </div>
      </section>

      <div className="qu-grid">
        <div className="qu-main">
          <section className="st-panel" aria-labelledby="qu-trip">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="qu-trip">
                Trip
              </h2>
              <p className="st-panel__meta">
                {busLabel(e.busCode)}, {e.routeName}
              </p>
            </div>
            <ol className="qu-stops">
              <li>
                <span className="qu-stops__time">{formatIstTime(e.boardAt)}</span>
                <span>
                  <strong>{e.fromCity}</strong>
                  {e.fromPoint ? `, ${e.fromPoint}` : ''}
                  <span className="qu-stops__date">{formatIstDate(e.boardAt)}</span>
                </span>
              </li>
              <li>
                <span className="qu-stops__time">{formatIstTime(e.dropAt)}</span>
                <span>
                  <strong>{e.toCity}</strong>
                  {e.toPoint ? `, ${e.toPoint}` : ''}
                  <span className="qu-stops__date">{formatIstDate(e.dropAt)}</span>
                </span>
              </li>
            </ol>
          </section>

          <section className="st-panel" aria-labelledby="qu-seats">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="qu-seats">
                Seats asked for
              </h2>
              <p className="st-panel__meta">
                Quoted {formatRupees(e.totalPaise)}
                {e.surchargePercent ? `, with +${e.surchargePercent}%` : ''}
              </p>
            </div>
            <ul className="qu-asked">
              {e.seatList.map((s, i) => (
                <li key={s.label}>
                  <span className="qu-seat qu-seat--lg">{s.label}</span>
                  <span className="qu-asked__what">
                    {CLASS_WORDS[s.seatClass]}
                    {s.partly ? <span className="qu-asked__note">Free part of the way: the conductor decides</span> : null}
                  </span>
                  <span className="qu-asked__fare">{s.farePaise === null ? 'Fare on request' : formatRupees(s.farePaise)}</span>
                  {e.passengerList[i] ? (
                    <span className="qu-asked__who">
                      {e.passengerList[i]!.name}, {e.passengerList[i]!.age}, {genderWord(e.passengerList[i]!.gender)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="qu-side">
          <section className="st-panel" aria-labelledby="qu-contact">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="qu-contact">
                Contact
              </h2>
            </div>
            <div className="qu-contact">
              <p className="qu-contact__name">{e.customerName}</p>
              <a className="pl-call" href={telOf(e.phone)}>
                <PhoneIcon />
                <span>{formatPhone(e.phone)}</span>
              </a>
              {e.email ? <p className="qu-contact__mail">{e.email}</p> : null}
            </div>
          </section>

          <section className="st-panel" aria-labelledby="qu-tl">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="qu-tl">
                What happened
              </h2>
            </div>
            <ol className="qu-tl">
              {e.events.map((ev, i) => (
                <li key={i}>
                  <span className="qu-tl__t">{EVENT_WORDS[ev.kind] ?? ev.kind}</span>
                  <span className="qu-tl__x">
                    {formatIstDateTime(ev.at, now)}
                    {ev.by ? `, ${ev.by}` : ''}
                    {ev.text && ev.kind !== 'ticketed' ? `. ${ev.text}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
