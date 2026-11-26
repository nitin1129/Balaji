import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import CancelEnquiry from '@/components/booking/CancelEnquiry';
import ChatPanel from '@/components/chat/ChatPanel';
import { CheckIcon, TicketIcon } from '@/components/booking/icons';
import { canCancel, cancelledByCustomer, enquiryTimeline, GENDERS, heldLine, quoteWords, STATUS_CHIP } from '@/lib/domain/enquiry';
import { formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { getMyEnquiry } from '@/lib/server/enquiries';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Your enquiry · Bus Radio', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const CLASS_LABEL = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;

/** /account/enquiries/12: where one of the customer's own enquiries stands. Anyone else's is a 404. */
export default async function EnquiryPage({ params, searchParams }: Props) {
  const me = await requireRole('customer');
  const [{ id: raw }, sp] = await Promise.all([params, searchParams]);
  const id = /^\d{1,15}$/.test(raw) ? Number(raw) : Number.NaN;
  const e = await getMyEnquiry(id, me.id);
  if (!e) notFound();

  const now = new Date();
  const chip = STATUS_CHIP[e.status];
  const t = enquiryTimeline(
    e.status,
    e.events.map((x) => ({ kind: x.kind, at: x.at })),
  );
  const gone = e.boardAt.getTime() <= now.getTime();
  const justSent = sp.sent === '1' && e.status === 'sent';
  const genderOf = (g: string) => GENDERS.find((x) => x.id === g)?.label ?? '';

  return (
    <div className="bk bk--account">
      <div className="bk-night bk-night--short">
        <BookingHeader me={me} here={`/account/enquiries/${e.id}`} back={{ href: '/account', label: 'My trips' }} />
      </div>

      <main className="bk-track">
        <div className="bk-track__head">
          <div>
            <h1 className="bk-track__title">
              {e.fromCity} to {e.toCity}
            </h1>
            <p className="bk-track__sub">
              <span className="bk-track__when">
                {formatIstDate(e.boardAt)}, {formatIstTime(e.boardAt)}
              </span>
              <span className="bk-track__sent">Enquiry sent {formatIstDateTime(e.createdAt, now)}</span>
            </p>
          </div>
          <span className={`bk-stat bk-stat--${chip.tone}`}>{chip.label}</span>
        </div>

        {e.status === 'seats_held' && e.heldUntil ? (
          <p className="bk-track__held" role="status">
            {heldLine(e.heldUntil, now, formatIstTime)}
          </p>
        ) : null}
        {e.status === 'ticketed' && e.ticketPath ? (
          <div className="bk-track__ticket">
            <p>Your ticket is ready. Show it to the conductor when you board.</p>
            <a className="bk-btn" href={e.ticketPath}>
              <TicketIcon />
              View ticket
            </a>
          </div>
        ) : null}

        {justSent ? (
          <div className="bk-sent" role="status">
            <span className="bk-sent__slot" aria-hidden="true" />
            <div className="bk-sent__paper">
              <span className="bk-sent__tick" aria-hidden="true">
                <CheckIcon />
              </span>
              <div>
                <p className="bk-sent__t">Enquiry sent</p>
                <p className="bk-sent__x">An agent or our team picks it up soon and holds your seats from then. Each step shows here.</p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="bk-track__grid">
          <section className="bk-panel" aria-labelledby="bk-tl-title">
            <h2 className="bk-panel__title" id="bk-tl-title">
              Where it stands
            </h2>
            <ol className="bk-tl">
              {t.steps.map((s) => (
                <li key={s.id} className="bk-tl__step" data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
                  <span className="bk-tl__dot" aria-hidden="true">
                    {s.state === 'done' ? <CheckIcon /> : null}
                  </span>
                  <div className="bk-tl__body">
                    <p className="bk-tl__t">
                      {s.title}
                      <span className="bk-visually-hidden">
                        {s.state === 'done' ? ', done' : s.state === 'current' ? ', next' : s.state === 'skipped' ? ', not reached' : ', to come'}
                      </span>
                    </p>
                    {s.state === 'done' && s.at ? <p className="bk-tl__x">{formatIstDateTime(s.at, now)}</p> : null}
                    {s.state === 'current' && !gone ? <p className="bk-tl__x">{s.waiting}.</p> : null}
                  </div>
                </li>
              ))}
              {t.end ? (
                <li className="bk-tl__step" data-state="end">
                  <span className="bk-tl__dot" aria-hidden="true" />
                  <div className="bk-tl__body">
                    <p className="bk-tl__t">{t.end.kind === 'cancelled' ? 'Cancelled' : 'Closed'}</p>
                    <p className="bk-tl__x">
                      {t.end.kind === 'expired' ? 'This enquiry was closed' : cancelledByCustomer(e.events, me.id) ? 'You cancelled this enquiry' : 'Cancelled by Bus Radio'}
                      {t.end.at ? `, ${formatIstDateTime(t.end.at, now)}` : ''}.
                    </p>
                  </div>
                </li>
              ) : null}
            </ol>
          </section>

          <div className="bk-track__side">
            <section className="bk-panel" aria-labelledby="bk-tr-title">
              <h2 className="bk-panel__title" id="bk-tr-title">
                Your trip
              </h2>
              <dl className="bk-tr__dl">
                <div className="bk-tr__row">
                  <dt>Bus</dt>
                  <dd>
                    <span className="bk-tr__strong">{e.busName}</span>
                    {e.tripStatus === 'cancelled' ? <span className="bk-tr__muted"> This trip has been cancelled.</span> : null}
                  </dd>
                </div>
                <div className="bk-tr__row">
                  <dt>Boarding</dt>
                  <dd>
                    <span className="bk-tr__strong">
                      {formatIstDate(e.boardAt)}, {formatIstTime(e.boardAt)}
                    </span>
                    <br />
                    {e.fromPoint}, {e.fromCity}
                  </dd>
                </div>
                <div className="bk-tr__row">
                  <dt>Drop</dt>
                  <dd>
                    <span className="bk-tr__strong">
                      {formatIstDate(e.dropAt)}, {formatIstTime(e.dropAt)}
                    </span>
                    <br />
                    {e.toPoint}, {e.toCity}
                  </dd>
                </div>
                <div className="bk-tr__row">
                  <dt>Seats</dt>
                  <dd>
                    <ul className="bk-tr__seats">
                      {e.seatList.map((s) => (
                        <li key={s.label} className="bk-tr__seat">
                          <span className="bk-sum__label">{s.label}</span>
                          <span className="bk-sum__what">
                            {CLASS_LABEL[s.seatClass]}
                            {s.partly ? <span className="bk-sum__ask">Free part of the way, conductor decides</span> : null}
                          </span>
                          <span className="bk-tr__price">
                            {s.farePaise !== null ? formatRupees(s.farePaise) : 'Fare on request'}
                            {s.fareProvisional && s.farePaise !== null ? <span className="bk-sum__if">(if the conductor agrees)</span> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="bk-tr__total">
                      <span>Quoted total</span>
                      <span>{quoteWords(e.seatList, formatRupees)}</span>
                    </p>
                    <p className="bk-tr__muted">
                      {e.surchargePercent > 0 ? `Includes +${e.surchargePercent}% for your travel date. ` : ''}Our team confirms the fare before you pay.
                    </p>
                  </dd>
                </div>
                <div className="bk-tr__row">
                  <dt>{e.passengers.length === 1 ? 'Passenger' : 'Passengers'}</dt>
                  <dd>
                    <ul className="bk-tr__people">
                      {e.passengers.map((p, i) => (
                        <li key={i}>
                          <span className="bk-tr__strong">{p.name}</span>, {p.age}, {genderOf(p.gender).toLowerCase()}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
                <div className="bk-tr__row">
                  <dt>Contact</dt>
                  <dd>
                    {formatPhone(e.contactPhone)}
                    {e.email ? (
                      <>
                        <br />
                        {e.email}
                      </>
                    ) : null}
                  </dd>
                </div>
              </dl>
            </section>

            {/* stays mounted when the page comes back cancelled, so it can say so and keep focus */}
            {(canCancel(e.status) && !gone) || e.status === 'cancelled' ? (
              <CancelEnquiry id={e.id} open={canCancel(e.status) && !gone} />
            ) : e.status === 'ticketed' ? (
              <p className="bk-cx__done">Your ticket is issued. To cancel it, ask our team.</p>
            ) : gone && canCancel(e.status) ? (
              <p className="bk-cx__done">This bus has left, so this enquiry can no longer change.</p>
            ) : null}
          </div>

          <div className="ch-mount">
            <ChatPanel enquiryId={e.id} thread="customer" />
          </div>
        </div>
      </main>

      <BookingFooter me={me} />
    </div>
  );
}
