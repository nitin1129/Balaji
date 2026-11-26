import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import AccountShell from '@/components/booking/AccountShell';
import CancelEnquiry from '@/components/booking/CancelEnquiry';
import ChatPanel from '@/components/chat/ChatPanel';
import { CheckIcon, ClockIcon, PhoneIcon, RupeeIcon, TicketIcon, UserIcon } from '@/components/booking/icons';
import { StageChip } from '@/components/booking/StageChip';
import { handlerLine, stageTimeline } from '@/lib/domain/customer-stage';
import { canCancel, cancelledByCustomer, GENDERS, quoteWords } from '@/lib/domain/enquiry';
import { needHelp } from '@/lib/domain/settings';
import { formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { trackEnquiry } from '@/lib/server/customer';
import { requireRole } from '@/lib/server/guard';
import { getPublicSettings } from '@/lib/server/settings';

export const metadata: Metadata = { title: 'Your enquiry · Bus Radio', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const CLASS_LABEL = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;

/** /account/enquiries/12: where one of the customer's own enquiries stands. Anyone else's is a 404. */
export default async function EnquiryPage({ params, searchParams }: Props) {
  const me = await requireRole('customer');
  const [{ id: raw }, sp] = await Promise.all([params, searchParams]);
  const id = /^\d{1,15}$/.test(raw) ? Number(raw) : Number.NaN;
  const now = new Date();
  const [e, site] = await Promise.all([trackEnquiry(id, me, now), getPublicSettings()]);
  if (!e) notFound();

  const t = stageTimeline(
    e.status,
    e.events.map((x) => ({ kind: x.kind, at: x.at })),
    { contacted: e.contactedAt !== null, payAsked: e.pay !== null, contactedAt: e.contactedAt, payAskedAt: e.pay?.askedAt ?? null },
  );
  const gone = e.boardAt.getTime() <= now.getTime();
  const justSent = sp.sent === '1' && e.status === 'sent';
  const genderOf = (g: string) => GENDERS.find((x) => x.id === g)?.label ?? '';
  const help = needHelp(site);
  const who = handlerLine(e.stage, e.handler, { agentCity: e.agentCity, teamAt: e.teamAt, now, time: formatIstTime });
  const agentFirst = e.agentCity && e.teamAt && e.teamAt.getTime() > now.getTime();

  return (
    <AccountShell
      me={me}
      here={`/account/enquiries/${e.id}`}
      back={{ href: '/account/enquiries', label: 'All enquiries' }}
      title={`${e.fromCity} to ${e.toCity}`}
      sub={
        <>
          {formatIstDate(e.boardAt)}, {formatIstTime(e.boardAt)}. Enquiry sent {formatIstDateTime(e.createdAt, now)}.
        </>
      }
      actions={<StageChip stage={e.stage} />}
      className="bk--track"
    >
      <div className="bk-trk">
        <div className="bk-trk__status">
          {justSent ? (
            <section className="bk-sentbox" role="status" aria-labelledby="bk-sent-title">
              <span className="bk-sentbox__tick" aria-hidden="true">
                <CheckIcon />
              </span>
              <div>
                <h2 className="bk-sentbox__title" id="bk-sent-title">
                  Enquiry sent. You pay nothing yet.
                </h2>
                <ol className="bk-sentbox__next">
                  <li>
                    <strong>{agentFirst ? `An agent in ${e.agentCity} calls you by ${formatIstTime(e.teamAt!)}.` : 'Our ticket team contacts you next.'}</strong>{' '}
                    {agentFirst ? 'If nobody has by then, our ticket team will.' : 'By phone, or here in the chat.'} Keep {formatPhone(e.contactPhone)} near you.
                  </li>
                  <li>They check seats with the bus and hold them for you. Final seat numbers may differ from your pick.</li>
                  <li>You get a UPI payment request. Pay before the hold ends and your ticket is issued here.</li>
                </ol>
              </div>
            </section>
          ) : null}

          {e.pay ? (
            <section className="bk-paybox" aria-labelledby="bk-pay-title">
              <div>
                <h2 className="bk-paybox__title" id="bk-pay-title">
                  Pay {formatRupees(e.pay.amountPaise)} to keep your seats
                </h2>
                <p className="bk-paybox__text">
                  <ClockIcon />
                  Your seats are held until {formatIstTime(e.pay.until)}. Pay by any UPI app, then send the payment screenshot in the chat.
                </p>
              </div>
              <a className="bk-btn bk-paybox__go" href={`/p/${e.pay.code}`}>
                <RupeeIcon />
                Pay now
              </a>
            </section>
          ) : null}

          {e.stage === 'ticketed' && e.ticketPath ? (
            <section className="bk-paybox bk-paybox--good" aria-labelledby="bk-tk-title">
              <div>
                <h2 className="bk-paybox__title" id="bk-tk-title">
                  Your ticket is ready
                </h2>
                <p className="bk-paybox__text">Show it to the conductor when you board. Your final seat numbers are on it.</p>
              </div>
              <a className="bk-btn bk-paybox__go" href={e.ticketPath}>
                <TicketIcon />
                View ticket
              </a>
            </section>
          ) : null}

          <section className="bk-who" aria-labelledby="bk-who-title">
            <span className="bk-who__avatar" aria-hidden="true">
              {e.handler?.firstName ? e.handler.firstName.charAt(0).toUpperCase() : <UserIcon />}
            </span>
            <div>
              <h2 className="bk-who__k" id="bk-who-title">
                {e.handler ? (e.handler.kind === 'agent' ? 'Your travel agent' : 'Our ticket team') : 'Who will contact you'}
              </h2>
              <p className="bk-who__line">{who}</p>
            </div>
            {help?.phone ? (
              <a className="bk-who__call" href={help.phone.href}>
                <PhoneIcon />
                Call us
              </a>
            ) : null}
          </section>

          <section className="bk-panel bk-tl2" aria-labelledby="bk-tl-title">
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
                    {s.state === 'current' && !gone ? <p className="bk-tl__x">{s.waiting}</p> : null}
                  </div>
                </li>
              ))}
              {t.end ? (
                <li className="bk-tl__step" data-state="end">
                  <span className="bk-tl__dot" aria-hidden="true" />
                  <div className="bk-tl__body">
                    <p className="bk-tl__t">{t.end.kind === 'cancelled' ? 'Cancelled' : 'Expired'}</p>
                    <p className="bk-tl__x">
                      {t.end.kind === 'expired' ? 'This enquiry closed without a ticket' : cancelledByCustomer(e.events, me.id) ? 'You cancelled this enquiry' : 'Cancelled by Bus Radio'}
                      {t.end.at ? `, ${formatIstDateTime(t.end.at, now)}` : ''}.
                    </p>
                  </div>
                </li>
              ) : null}
            </ol>
          </section>
        </div>

        <div className="bk-trk__chat ch-mount" id="chat">
          <ChatPanel enquiryId={e.id} thread="customer" />
        </div>

        <div className="bk-trk__details">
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
                <dt>Seats you asked for</dt>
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
                    {e.surchargePercent > 0 ? `Includes +${e.surchargePercent}% for your travel date. ` : ''}Your seat choice is a preference: final seat numbers are confirmed by
                    our team or the conductor. The fare is confirmed before you pay.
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
            <p className="bk-cx__done">Your ticket is issued. To cancel it, open My bookings.</p>
          ) : gone && canCancel(e.status) ? (
            <p className="bk-cx__done">This bus has left, so this enquiry can no longer change.</p>
          ) : null}
        </div>
      </div>
    </AccountShell>
  );
}
