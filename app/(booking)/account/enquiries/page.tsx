import type { Metadata } from 'next';
import AccountShell from '@/components/booking/AccountShell';
import { ArrowIcon, ChatIcon, RupeeIcon, SearchIcon, TrackIcon } from '@/components/booking/icons';
import { StageChip, StageMeter } from '@/components/booking/StageChip';
import { handlerLine, STAGE_STEPS } from '@/lib/domain/customer-stage';
import { formatIstDate, formatIstTime, formatRupees } from '@/lib/format';
import { isOpenEnquiry, trackEnquiries, type TrackedEnquiry } from '@/lib/server/customer';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Enquiries · Bus Radio', robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** What is being waited on now, in a line: "Next: Contacting you". */
function nextLine(e: TrackedEnquiry): string | null {
  if (e.stage === 'cancelled') return e.tripStatus === 'cancelled' ? 'This trip was cancelled by Bus Radio.' : 'This enquiry was cancelled.';
  if (e.stage === 'expired') return 'This enquiry closed without a ticket.';
  if (e.stage === 'ticketed') return 'Your ticket is ready.';
  const i = STAGE_STEPS.findIndex((s) => s.id === e.stage);
  const next = e.stage === 'checking' ? STAGE_STEPS[i] : STAGE_STEPS[i + 1];
  return next ? `Next: ${next.title}` : null;
}

/** /account/enquiries: every enquiry the customer sent, open ones first, each with where it stands. */
export default async function EnquiriesPage({ searchParams }: Props) {
  const me = await requireRole('customer');
  const sp = await searchParams;
  const now = new Date();
  const all = await trackEnquiries(me, now);
  const open = all.filter((e) => isOpenEnquiry(e, now)).sort((a, b) => Number(Boolean(b.pay)) - Number(Boolean(a.pay)) || a.boardAt.getTime() - b.boardAt.getTime());
  const past = all.filter((e) => !isOpenEnquiry(e, now));
  const showPast = sp.show === 'past';
  const list = showPast ? past : open;

  return (
    <AccountShell
      me={me}
      here="/account/enquiries"
      title="Enquiries"
      sub="Follow each enquiry from received to ticket issued. Who is handling it, and the chat, are one tap away."
      actions={
        <a className="bk-btn" href="/book">
          <SearchIcon />
          New enquiry
        </a>
      }
    >
      <nav className="bk-switch" aria-label="Which enquiries">
        <a className="bk-switch__a" href="/account/enquiries" aria-current={!showPast ? 'page' : undefined}>
          Open <span className="bk-switch__n">{open.length}</span>
        </a>
        <a className="bk-switch__a" href="/account/enquiries?show=past" aria-current={showPast ? 'page' : undefined}>
          Past <span className="bk-switch__n">{past.length}</span>
        </a>
      </nav>

      {list.length === 0 ? (
        <div className="bk-emptyp">
          <span className="bk-emptyp__icon" aria-hidden="true">
            <TrackIcon />
          </span>
          <h2 className="bk-emptyp__title">{showPast ? 'No past enquiries' : all.length ? 'No open enquiries' : 'No enquiries yet'}</h2>
          <p className="bk-emptyp__text">
            {showPast
              ? 'Enquiries that are ticketed, cancelled or closed show here.'
              : 'Pick a bus and the seats you would like, then send an enquiry. Each step shows here, from received to ticket issued.'}
          </p>
          <a className="bk-btn" href="/book">
            Find a bus
          </a>
        </div>
      ) : (
        <ul className="bk-eqs">
          {list.map((e) => (
            <li key={e.id}>
              <EnquiryRow e={e} now={now} />
            </li>
          ))}
        </ul>
      )}

      <section className="bk-legend" aria-labelledby="bk-legend-title">
        <h2 className="bk-legend__title" id="bk-legend-title">
          What each step means
        </h2>
        <ol className="bk-legend__list">
          {STAGE_STEPS.map((s, i) => (
            <li key={s.id}>
              <span className="bk-legend__n" aria-hidden="true">
                {i + 1}
              </span>
              <span>
                <strong>{s.title}.</strong> {LEGEND[s.id]}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </AccountShell>
  );
}

const LEGEND: Record<(typeof STAGE_STEPS)[number]['id'], string> = {
  received: 'We have your enquiry.',
  processing: 'An agent or our ticket team has picked it up.',
  contacting: 'They are calling or writing to you about seats.',
  held: 'Seats are held on the bus for you for a short while.',
  awaiting_pay: 'A UPI payment request is ready. Pay before the hold ends.',
  checking: 'Your payment is checked against the request.',
  ticketed: 'Your ticket is issued. Show it on your phone when you board.',
};

function EnquiryRow({ e, now }: { e: TrackedEnquiry; now: Date }) {
  const href = `/account/enquiries/${e.id}`;
  const line = nextLine(e);
  return (
    <article className="bk-eq" data-stage={e.stage}>
      <div className="bk-eq__top">
        <h2 className="bk-eq__route">
          <a href={href} className="bk-eq__link">
            {e.fromCity} to {e.toCity}
          </a>
        </h2>
        <StageChip stage={e.stage} />
      </div>
      <p className="bk-eq__when">
        {formatIstDate(e.boardAt)}, {formatIstTime(e.boardAt)}
        {e.fromPoint ? `, from ${e.fromPoint}` : ''}
      </p>
      <p className="bk-eq__meta">
        {e.busName}. {e.seats.length === 1 ? 'Seat' : 'Seats'} you asked for: {e.seats.join(', ')}. Quoted {formatRupees(e.totalPaise)}
        {e.unpriced ? ' plus fares on request' : ''}.
      </p>
      <div className="bk-eq__progress">
        <StageMeter stage={e.stage} />
        {line ? <span className="bk-eq__next">{line}</span> : null}
      </div>
      <p className="bk-eq__who">{handlerLine(e.stage, e.handler, { agentCity: e.agentCity, teamAt: e.teamAt, now, time: formatIstTime })}</p>

      {e.pay || e.unread > 0 ? (
        <div className="bk-eq__acts">
          {e.pay ? (
            <a className="bk-btn bk-eq__pay" href={`/p/${e.pay.code}`}>
              <RupeeIcon />
              Pay {formatRupees(e.pay.amountPaise)}
            </a>
          ) : null}
          {e.pay ? <span className="bk-eq__until">Hold ends {formatIstTime(e.pay.until)}</span> : null}
          {e.unread > 0 ? (
            <a className="bk-eq__unread" href={`/account/chats?e=${e.id}`}>
              <ChatIcon />
              {e.unread === 1 ? '1 new message' : `${e.unread} new messages`}
            </a>
          ) : null}
        </div>
      ) : null}
      <span className="bk-eq__open" aria-hidden="true">
        Track
        <ArrowIcon />
      </span>
    </article>
  );
}
