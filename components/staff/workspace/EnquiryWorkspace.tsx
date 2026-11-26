import '@/styles/staff/agents.css';
import '@/styles/staff/payments.css';
import '@/styles/staff/workspace.css';
import { CheckIcon, PhoneIcon, SeatIcon, TicketIcon } from '@/components/icons';
import { GENDERS } from '@/lib/domain/enquiry';
import { busLabel, formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import type { EnquiryDetail } from '@/lib/server/enquiry-desk';
import type { QueueItem } from '@/lib/server/enquiry-queue';
import type { EnquiryPayment } from '@/lib/server/team-workspace';
import Badge from '../Badge';
import Button from '../Button';
import PageHeader from '../PageHeader';
import PayButton from '../pay/PayButton';
import PaymentsQueue from '../payments/PaymentsQueue';
import ClaimButton from '../queue/ClaimButton';
import { waitingWords } from '../queue/QueueList';
import ReleaseButton from '../queue/ReleaseButton';
import WorkspaceTabs from './WorkspaceTabs';

/* The ticket team's enquiry workspace: the enquiry on the left (what to do now, the customer, the
   journey, who travels in which seat), the live seat map for exactly the customer's part of the route
   in the middle (the trip desk, filled in from the enquiry while it is theirs to hold), and the chat
   with the customer on the right. Above it, the five steps from pick-up to ticket with the current
   one marked. The ticket is issued only from a checked payment: the screenshot's UTR is typed and
   confirmed (the same card as Payments to check), never by the desk's own "Payment received". */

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

export type StepId = 'claim' | 'hold' | 'pay' | 'check' | 'issue';

export const STEPS: { id: StepId; label: string; sub: string }[] = [
  { id: 'claim', label: 'Claim', sub: 'Pick it up' },
  { id: 'hold', label: 'Pick seats and hold', sub: 'On the seat map' },
  { id: 'pay', label: 'Send the pay link', sub: 'Or get a screenshot in chat' },
  { id: 'check', label: 'Check the payment', sub: 'Type the UTR' },
  { id: 'issue', label: 'Confirm and issue', sub: 'The ticket goes out' },
];

/** Which step the enquiry is at: null once it is ticketed (every step done) or closed. */
export function currentStep(status: EnquiryDetail['status'], proofsWaiting: number): StepId | null {
  if (status === 'sent') return 'claim';
  if (status === 'claimed') return 'hold';
  if (status === 'seats_held' || status === 'payment_check') return proofsWaiting > 0 ? 'check' : 'pay';
  return null;
}

function Steps({ at, done }: { at: StepId | null; done: boolean }) {
  const i = at ? STEPS.findIndex((s) => s.id === at) : done ? STEPS.length : -1;
  const now = at ? STEPS[i] : null;
  return (
    <nav className="tw-steps" aria-label="Steps from enquiry to ticket" style={{ '--tw-at': Math.max(0, Math.min(i, STEPS.length - 1)), '--tw-n': STEPS.length } as React.CSSProperties}>
      <p className="tw-steps__now">
        {now ? (
          <>
            <span className="tw-steps__count">
              Step {i + 1} of {STEPS.length}
            </span>{' '}
            {now.label}
          </>
        ) : done ? (
          <>
            <span className="tw-steps__count">All {STEPS.length} steps done</span> Ticket issued
          </>
        ) : (
          <span className="tw-steps__count">Closed</span>
        )}
      </p>
      <ol className="tw-steps__list">
        {STEPS.map((s, k) => {
          const state = k < i ? 'done' : k === i && at ? 'here' : 'next';
          return (
            <li key={s.id} className="tw-step" data-state={state} aria-current={state === 'here' ? 'step' : undefined}>
              <span className="tw-step__dot" aria-hidden="true">
                {state === 'done' ? <CheckIcon /> : k + 1}
              </span>
              <span className="tw-step__text">
                <span className="tw-step__label">
                  {s.label}
                  {state === 'done' ? <span className="sr-only"> (done)</span> : state === 'here' ? <span className="sr-only"> (now)</span> : null}
                </span>
                <span className="tw-step__sub">{s.sub}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The current step's words and its one action, at the top of the enquiry. */
function NowBox({ e, q, me, at, payment, now }: { e: EnquiryDetail; q: QueueItem; me: SessionUser; at: StepId | null; payment: EnquiryPayment | null; now: Date }) {
  const mine = e.claimedBy?.id === me.id;
  const withAgents = !e.claimedBy && q.side === 'agents';
  const label = `${e.customerName}, ${e.fromCity} to ${e.toCity}`;
  const someoneElse = e.claimedBy && !mine;
  let title = '';
  let body: React.ReactNode = null;
  let act: React.ReactNode = null;

  if (e.gone && e.status !== 'ticketed') {
    title = 'The bus has left';
    body = <p>The bus has left {e.fromCity}. Nothing more can be sold on this enquiry.</p>;
  } else if (e.status === 'cancelled' || e.status === 'expired') {
    title = 'This enquiry is closed';
    body = <p>The customer cancelled it, or it closed on its own. Nothing more to do.</p>;
  } else if (e.status === 'ticketed') {
    title = 'Ticket issued';
    body = <p>{e.booking ? `${e.booking.code} is paid and ticketed. The customer has the ticket link in the chat.` : 'The customer has the ticket link in the chat.'}</p>;
    act = e.booking ? (
      <>
        <Button variant="primary" icon={TicketIcon} href={`/t/${e.booking.ticketToken}`}>
          Open ticket
        </Button>
        <Button variant="ghost" href={`/team/bookings/${e.booking.id}`}>
          Open booking
        </Button>
      </>
    ) : null;
  } else if (someoneElse) {
    title = `${e.claimedBy!.name} has this enquiry`;
    body = <p>They hold the seats, take the payment and answer the customer. You can follow along here.</p>;
  } else if (at === 'claim') {
    title = 'Pick it up first';
    body = withAgents ? (
      <p>The agents have this one until {formatIstTime(q.teamAt)}. It comes to the team then if nobody picks it up.</p>
    ) : (
      <p>Picking it up makes it yours: nobody else works on it, and the seat map below fills in with what the customer asked for. {waitingWords(e.createdAt, now)}.</p>
    );
    act = withAgents ? null : <ClaimButton id={e.id} label={label} primary />;
  } else if (at === 'hold') {
    title = 'Pick the seats and hold them';
    body = (
      <p>
        {e.seats.join(', ')} {e.seats.length === 1 ? 'is' : 'are'} picked on the seat map with the passengers filled in. Change anything that is not right, then press <strong>Hold seats</strong>. The hold keeps them while the customer pays.
      </p>
    );
    act = (
      <>
        <button type="button" className="st-btn st-btn--primary st-btn--md tw-go" data-tw-go="seats">
          <SeatIcon />
          <span>Go to the seat map</span>
        </button>
        <ReleaseButton id={e.id} />
      </>
    );
  } else if (at === 'pay' && e.booking) {
    const asking = payment?.withConductor ?? [];
    title = asking.length ? 'Waiting for the conductor' : 'Ask the customer to pay';
    body = (
      <>
        <p>
          {e.booking.code} holds the seats{e.booking.holdExpiresAt ? ` until ${formatIstTime(e.booking.holdExpiresAt)}` : ''}.{' '}
          {asking.length
            ? `${asking.join(', ')} ${asking.length === 1 ? 'is' : 'are'} free only part of the way, so the conductor decides first. Send the pay link once they answer.`
            : 'Send the pay link: it goes into the chat with the amount and the QR. Or wait for the customer to send a payment screenshot in the chat.'}
        </p>
      </>
    );
    act = (
      <>
        {asking.length ? null : <PayButton bookingId={e.booking.id} code={e.booking.code} />}
        <Button variant="ghost" size="sm" href={`/team/bookings/${e.booking.id}`}>
          Open booking
        </Button>
      </>
    );
  } else if (at === 'check' && e.booking && payment) {
    title = 'Check the payment, then issue the ticket';
    body = (
      <p>
        Compare the screenshot with the amount and the UPI ID. Type the 12-digit UTR from it and press <strong>Confirm and issue ticket</strong>. Something wrong? Send it back with a reason.
      </p>
    );
    act = (
      <div className="tw-proofs">
        <PaymentsQueue proofs={payment.proofs} base="/team" now={now.toISOString()} />
      </div>
    );
  }

  if (!title) return null;
  return (
    <section className="tw-now" aria-labelledby="tw-now-title" data-step={at ?? undefined}>
      <h2 className="tw-now__title" id="tw-now-title">
        {title}
      </h2>
      <div className="tw-now__body">{body}</div>
      {act ? <div className="tw-now__act">{act}</div> : null}
    </section>
  );
}

function EnquiryColumn({ e, q, me, at, payment, now }: { e: EnquiryDetail; q: QueueItem; me: SessionUser; at: StepId | null; payment: EnquiryPayment | null; now: Date }) {
  return (
    <div className="tw-stack">
      <NowBox e={e} q={q} me={me} at={at} payment={payment} now={now} />

      <section className="st-panel tw-card" aria-labelledby="tw-who">
        <h2 className="tw-card__title" id="tw-who">
          Customer
        </h2>
        <p className="tw-who__name">{e.customerName}</p>
        <a className="tw-call" href={telOf(e.phone)}>
          <PhoneIcon />
          <span>
            Call <span className="tw-call__num">{formatPhone(e.phone)}</span>
          </span>
        </a>
        {e.email ? <p className="tw-who__mail">{e.email}</p> : null}
      </section>

      <section className="st-panel tw-card" aria-labelledby="tw-route">
        <h2 className="tw-card__title" id="tw-route">
          Journey
        </h2>
        <ol className="tw-route">
          <li className="tw-route__stop">
            <span className="tw-route__time">{formatIstTime(e.boardAt)}</span>
            <span className="tw-route__place">
              <span className="tw-route__city">
                <span className="sr-only">From </span>
                {e.fromCity}
              </span>
              {e.fromPoint ? <span className="tw-route__point">Boards at {e.fromPoint}</span> : null}
              <span className="tw-route__date">{formatIstDate(e.boardAt)}</span>
            </span>
          </li>
          <li className="tw-route__stop">
            <span className="tw-route__time">{formatIstTime(e.dropAt)}</span>
            <span className="tw-route__place">
              <span className="tw-route__city">
                <span className="sr-only">To </span>
                {e.toCity}
              </span>
              {e.toPoint ? <span className="tw-route__point">Gets off at {e.toPoint}</span> : null}
              <span className="tw-route__date">{formatIstDate(e.dropAt)}</span>
            </span>
          </li>
        </ol>
        <p className="tw-card__foot">
          {busLabel(e.busCode)}, {e.routeName}
        </p>
      </section>

      <section className="st-panel tw-card" aria-labelledby="tw-pax">
        <h2 className="tw-card__title" id="tw-pax">
          {e.passengers === 1 ? 'Passenger and seat' : `${e.passengers} passengers and seats`}
        </h2>
        <ul className="tw-pax">
          {e.seatList.map((s, i) => {
            const p = e.passengerList[i];
            return (
              <li key={s.label} className="tw-pax__row">
                <span className="qu-seat qu-seat--lg">{s.label}</span>
                <span className="tw-pax__who">
                  <span className="tw-pax__name">{p ? p.name : 'No passenger given'}</span>
                  <span className="tw-pax__meta">
                    {p ? `${p.age}, ${genderWord(p.gender)}. ` : ''}
                    {CLASS_WORDS[s.seatClass]}
                  </span>
                  {s.partly ? <span className="tw-pax__note">Free only part of the way: the conductor decides</span> : null}
                </span>
                <span className="tw-pax__fare">{s.farePaise === null ? 'On request' : formatRupees(s.farePaise)}</span>
              </li>
            );
          })}
        </ul>
        <p className="tw-card__foot tw-card__foot--total">
          <span>Quoted{e.surchargePercent ? `, with +${e.surchargePercent}%` : ''}</span>
          <strong>{formatRupees(e.totalPaise)}</strong>
        </p>
      </section>

      <details className="st-panel tw-card tw-history">
        <summary className="tw-history__sum">
          <span className="tw-card__title">What happened</span>
          <span className="tw-history__count">{e.events.length}</span>
        </summary>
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
      </details>

    </div>
  );
}

export default function EnquiryWorkspace({
  e,
  q,
  me,
  payment,
  desk,
  deskMode,
  chat,
  now,
}: {
  e: EnquiryDetail;
  q: QueueItem;
  me: SessionUser;
  payment: EnquiryPayment | null;
  /** The trip desk for the customer's part (DeskPage). */
  desk: React.ReactNode;
  /** 'book': filled in from the enquiry, to hold its seats; 'view': the live map only. */
  deskMode: 'book' | 'view';
  /** The chat with the customer, or a line saying who answers it. */
  chat: React.ReactNode;
  now: Date;
}) {
  const status = STATUS[e.status] ?? { label: e.status, tone: 'neutral' as const };
  const at = e.gone ? null : currentStep(e.status, payment?.proofs.length ?? 0);
  return (
    <div className="sf-page tw-page">
      <PageHeader
        title={`${e.fromCity} to ${e.toCity}`}
        description={
          <>
            {e.customerName}, boards {formatIstDate(e.boardAt)} at {formatIstTime(e.boardAt)} <Badge tone={status.tone}>{status.label}</Badge>
            {e.urgent && !e.gone ? (
              <>
                {' '}
                <Badge tone="warning">Boards soon</Badge>
              </>
            ) : null}
          </>
        }
      />

      <Steps at={at} done={e.status === 'ticketed'} />

      <WorkspaceTabs
        enquiry={<EnquiryColumn e={e} q={q} me={me} at={at} payment={payment} now={now} />}
        seats={
          <section className="tw-seats" aria-labelledby="tw-seats-title">
            <div className="tw-seats__head">
              <h2 className="tw-seats__title" id="tw-seats-title">
                Seats from {e.fromCity} to {e.toCity}
              </h2>
              <p className="tw-seats__meta">
                {deskMode === 'book' ? 'Live. Their seats are picked: hold them below.' : 'Live, for the customer’s part of the route. Tap a seat to see who is on it.'}
              </p>
            </div>
            {/* a new key once the seats are held: the desk starts again as the live map */}
            <div className="tw-desk" data-mode={deskMode} key={`${e.status}-${deskMode}`}>
              {desk}
            </div>
          </section>
        }
        chat={chat}
      />
    </div>
  );
}
