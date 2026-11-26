import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ChatPanel from '@/components/chat/ChatPanel';
import Badge from '@/components/staff/Badge';
import PageHeader from '@/components/staff/PageHeader';
import { telOf } from '@/components/staff/agents/AgentInbox';
import Countdown from '@/components/staff/agents/Countdown';
import ClaimButton from '@/components/staff/queue/ClaimButton';
import ReleaseButton from '@/components/staff/queue/ReleaseButton';
import { PhoneIcon } from '@/components/icons';
import { GENDERS } from '@/lib/domain/enquiry';
import { busLabel, formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { enquiryExtras, enquiryTrip, getQueueItem } from '@/lib/server/enquiry-queue';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Enquiry · Bus Radio agent' };

const CLASS_WORDS = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;
const genderWord = (g: string) => (GENDERS.find((x) => x.id === g)?.label ?? g).toLowerCase();

const STAGE: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' }> = {
  sent: { label: 'New', tone: 'warning' },
  claimed: { label: 'Yours: ask the conductor', tone: 'warning' },
  seats_held: { label: 'Seats held', tone: 'info' },
  payment_check: { label: 'Payment being checked', tone: 'info' },
  ticketed: { label: 'Ticketed', tone: 'success' },
};

const EVENT_WORDS: Record<string, string> = {
  sent: 'Enquiry sent',
  claimed: 'Claimed',
  seats_held: 'Seats held',
  hold_expired: 'Hold ran out',
  hold_released: 'Seats let go',
  payment_check: 'Payment sent for checking',
  ticketed: 'Ticket issued',
  cancelled: 'Cancelled',
  released: 'Let go',
  taken_back: 'Taken back by Bus Radio',
  to_team: 'Moved to the team',
};

/**
 * One enquiry for an agent: before claiming, the seats asked and the time left; once theirs, the
 * customer to call, the passengers, the trip's live seat counts and the conductor who holds the seats.
 */
export default async function AgentEnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('agent');
  const { id } = await params;
  const enquiryId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const now = new Date();
  const q = await getQueueItem(enquiryId, me, now);
  if (!q) notFound();
  const mine = q.handler?.id === me.id;
  const [trip, extras] = await Promise.all([enquiryTrip(q.tripId, now), enquiryExtras(q.id)]);
  const stage = STAGE[q.status] ?? { label: q.status, tone: 'neutral' as const };
  const gone = q.boardAt.getTime() <= now.getTime();

  return (
    <div className="sf-page qu-page">
      <PageHeader
        title={`${q.fromCity} to ${q.toCity}`}
        description={
          <>
            {formatIstDate(q.boardAt)} at {formatIstTime(q.boardAt)}, {busLabel(q.busCode)} <Badge tone={stage.tone}>{stage.label}</Badge>
            {q.urgent && !gone ? (
              <>
                {' '}
                <Badge tone="danger">Boards soon</Badge>
              </>
            ) : null}
          </>
        }
      />

      <section className="qu-next" aria-label="Next step">
        <div className="qu-next__text">
          {mine ? (
            <>
              <p className="qu-next__who">This enquiry is yours.</p>
              <p className="qu-next__sub">
                {q.status === 'claimed'
                  ? `Call ${trip?.conductor ? `${trip.conductor.name}, the conductor,` : 'the conductor'} to hold these seats for your customer. They show under your name on the conductor’s requests.`
                  : 'The conductor has the seats in hand. The ticket shows on the customer’s page once it is paid.'}
              </p>
            </>
          ) : (
            <>
              <p className="qu-next__who">Claim it to work it with the customer.</p>
              <p className="qu-next__sub">
                <Countdown until={q.teamAt.toISOString()} from={now.toISOString()} /> before our team takes it.
              </p>
            </>
          )}
        </div>
        <div className="qu-next__act">
          {!mine && q.status === 'sent' ? <ClaimButton id={q.id} label={`${q.fromCity} to ${q.toCity}`} verb="Claim" primary /> : null}
          {mine && q.status === 'claimed' && trip?.conductor?.phone ? (
            <a className="ag-tel" href={telOf(trip.conductor.phone)}>
              <PhoneIcon />
              Call {trip.conductor.name}
            </a>
          ) : null}
          {mine && q.status === 'claimed' && !gone ? <ReleaseButton id={q.id} after="/agent" /> : null}
        </div>
      </section>

      <div className="qu-grid">
        <div className="qu-main">
          <section className="st-panel" aria-labelledby="ag-seats-h">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="ag-seats-h">
                Seats asked for
              </h2>
              <p className="st-panel__meta">Quoted {formatRupees(q.totalPaise)}</p>
            </div>
            <ul className="qu-asked">
              {extras.seats.map((s, i) => (
                <li key={s.label}>
                  <span className="qu-seat qu-seat--lg">{s.label}</span>
                  <span className="qu-asked__what">
                    {CLASS_WORDS[s.seatClass]}
                    {s.partly ? <span className="qu-asked__note">Free part of the way: the conductor decides</span> : null}
                  </span>
                  <span className="qu-asked__fare">{s.farePaise === null ? 'Fare on request' : formatRupees(s.farePaise)}</span>
                  {mine && extras.passengers[i] ? (
                    <span className="qu-asked__who">
                      {extras.passengers[i]!.name}, {extras.passengers[i]!.age}, {genderWord(extras.passengers[i]!.gender)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          <section className="st-panel" aria-labelledby="ag-trip-h">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="ag-trip-h">
                The bus now
              </h2>
              <p className="st-panel__meta">{q.routeName}</p>
            </div>
            {trip ? (
              <div className="ag-trip">
                <span className="ag-trip__time">{formatIstTime(q.boardAt)}</span>
                <span className="ag-trip__what">
                  <span className="ag-trip__route">{busLabel(q.busCode)}</span>
                  <span className="ag-trip__sub">{trip.conductor ? `Conductor ${trip.conductor.name}` : 'No conductor yet'}</span>
                </span>
                <span className="ag-seats">
                  <span className="ag-seats__free" data-none={trip.free === 0 || undefined}>
                    {trip.free === 0 ? 'Full' : `${trip.free} free`}
                  </span>
                  <span className="ag-seats__rest">
                    {trip.booked} booked{trip.held ? `, ${trip.held} on hold` : ''}
                  </span>
                </span>
                {trip.conductor?.phone ? (
                  <a className="ag-tel" href={telOf(trip.conductor.phone)}>
                    <PhoneIcon />
                    {formatPhone(trip.conductor.phone)}
                  </a>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>

        <div className="qu-side">
          {mine ? (
            <section className="st-panel" aria-labelledby="ag-contact-h">
              <div className="st-panel__head">
                <h2 className="st-panel__title" id="ag-contact-h">
                  Customer
                </h2>
              </div>
              <div className="qu-contact">
                <p className="qu-contact__name">{q.customerName}</p>
                <a className="ag-tel" href={telOf(q.phone)}>
                  <PhoneIcon />
                  {formatPhone(q.phone)}
                </a>
                {extras.email ? <p className="qu-contact__mail">{extras.email}</p> : null}
              </div>
            </section>
          ) : null}

          <section className="st-panel" aria-labelledby="ag-tl-h">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="ag-tl-h">
                What happened
              </h2>
            </div>
            <ol className="qu-tl">
              {extras.events.map((ev, i) => (
                <li key={i}>
                  <span className="qu-tl__t">{EVENT_WORDS[ev.kind] ?? ev.kind}</span>
                  <span className="qu-tl__x">
                    {formatIstDateTime(ev.at, now)}
                    {mine && ev.by ? `, ${ev.by}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {mine ? (
        <div className="ch-pair">
          <ChatPanel enquiryId={q.id} thread="customer" />
          <ChatPanel enquiryId={q.id} thread="conductor" />
        </div>
      ) : null}
    </div>
  );
}
