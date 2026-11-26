'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertIcon, ArrowLeftIcon, CheckIcon, PhoneIcon, TicketIcon } from '@/components/icons';
import { cleanUtr } from '@/lib/domain/booking';
import { GENDERS } from '@/lib/domain/enquiry';
import { formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import { approveCancellationAction, declineCancellationAction, recordRefundAction, type CancelResult } from '@/lib/server/cancellation-actions';
import type { CancellationDetail as Detail, TimelineEntry } from '@/lib/server/cancellations';
import Badge from '../Badge';
import Button from '../Button';
import { Field } from '../Field';
import { toast } from '../Toast';
import { CX_STATUS } from './href';

/* One cancellation, the full picture: the trip, who travels in which seat, the money (what was paid
   and where, the tier, the quote, any change and why, the refund paid), the reason, and what
   happened. Its actions sit in the header: Approve (another amount needs a note) or Decline (with a
   reason), then Refund paid (with the UPI reference). Each opens its form in place under the header,
   never in a pop-up, and keeps what was typed when something is refused. */

const OFFLINE = 'Not saved: we could not reach Bus Radio. Check the connection and try again.';
const CLASS_WORDS = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;
const genderWord = (g: string) => GENDERS.find((x) => x.id === g)?.label ?? g;
const asDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));

/* the booking's own events, in words; the cancellation's carry their own words in their text */
const WORDS: Record<string, string> = {
  held: 'Seats held',
  confirmed: 'Payment received, ticket issued',
  released: 'Hold let go',
  expired: 'Hold ran out',
  seat_added: 'Seat added',
  request_approved: 'Seat request approved',
  request_declined: 'Seat request declined',
  payment_proof: 'Payment screenshot received',
  payment_rejected: 'Payment screenshot sent back',
};
const SELF_WORDED = new Set(['cancel_requested', 'cancelled', 'cancel_declined', 'refunded', 'commission_reversed']);

function Timeline({ events }: { events: TimelineEntry[] }) {
  if (events.length === 0) return <p className="bd-muted">Nothing recorded yet.</p>;
  return (
    <ol className="bd-timeline">
      {events.map((e, i) => {
        const self = SELF_WORDED.has(e.kind) && e.text;
        return (
          <li key={i} className="bd-event" data-kind={e.kind}>
            <span className="bd-event__dot" aria-hidden="true" />
            <div className="bd-event__text">
              <p className="bd-event__what">
                {self ? e.text : (WORDS[e.kind] ?? e.kind.replace(/_/g, ' '))}
                {!self && e.text ? <span className="bd-event__note">: {e.text}</span> : null}
              </p>
              <p className="bd-event__meta">
                {formatIstDateTime(asDate(e.at))}, {e.by ?? 'Bus Radio'}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function CancellationDetail({ detail, area, backHref, canRefund }: { detail: Detail; area: 'admin' | 'team'; backHref: string; canRefund: boolean }) {
  const { row: c, booking: b, paidTo, reversal, timeline } = detail;
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [mode, setMode] = useState<'idle' | 'approve' | 'decline' | 'refund'>('idle');
  const [amount, setAmount] = useState(String(Math.round(c.refundPaise / 100)));
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [utr, setUtr] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const base = `/${area}`;
  const st = CX_STATUS[c.status];
  const changedNow = Number(amount.replace(/[₹,\s]/g, '')) * 100 !== c.quotedPaise;
  const adjusted = c.refundPaise !== c.quotedPaise;
  const boardAt = asDate(c.boardAt);

  function open(next: typeof mode) {
    setErrors({});
    setMode(next);
  }

  async function act(fn: () => Promise<CancelResult>, done: string) {
    if (busy) return;
    setBusy(true);
    setErrors({});
    let r: CancelResult;
    try {
      r = await fn();
    } catch {
      r = { ok: false, errors: { form: OFFLINE } };
    }
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    toast(done);
    setMode('idle');
    startRefresh(() => router.refresh());
  }

  const approve = (e: React.FormEvent) => {
    e.preventDefault();
    void act(() => approveCancellationAction(c.id, { refundRupees: amount, note }), `${c.code} cancelled. Its seats are free again.`);
  };
  const decline = (e: React.FormEvent) => {
    e.preventDefault();
    void act(() => declineCancellationAction(c.id, reason), `Declined. ${c.code} stays an issued ticket.`);
  };
  const refund = (e: React.FormEvent) => {
    e.preventDefault();
    const u = cleanUtr(utr);
    if (!u.ok) return setErrors({ utr: u.error });
    void act(() => recordRefundAction(c.id, { utr }), `Refund for ${c.code} recorded.`);
  };

  const cancelBtn = (
    <Button variant="ghost" onClick={() => open('idle')} disabled={busy}>
      Cancel
    </Button>
  );

  return (
    <div className="sf-page bd-page cxd-page">
      <header className="st-page-head">
        <div className="st-page-head__text">
          <Link className="st-back" href={backHref}>
            <ArrowLeftIcon />
            <span>Cancellations</span>
          </Link>
          <h1 className="st-page-head__title">{c.code}</h1>
          <p className="st-page-head__desc">
            Cancellation for {c.who}, asked {formatIstDateTime(asDate(c.requestedAt))} <Badge tone={st.tone}>{st.label}</Badge>
          </p>
        </div>
        {c.status === 'requested' || (c.status === 'approved' && canRefund) ? (
          <div className="st-page-head__actions">
            {c.status === 'requested' ? (
              <>
                <Button variant="secondary" aria-expanded={mode === 'decline'} aria-controls="cxd-act" onClick={() => open('decline')}>
                  Decline
                </Button>
                <Button variant="primary" aria-expanded={mode === 'approve'} aria-controls="cxd-act" onClick={() => open('approve')}>
                  Approve
                </Button>
              </>
            ) : (
              <Button variant="primary" icon={CheckIcon} aria-expanded={mode === 'refund'} aria-controls="cxd-act" onClick={() => open('refund')}>
                Mark refund paid
              </Button>
            )}
          </div>
        ) : null}
      </header>

      <div id="cxd-act">
        {mode !== 'idle' ? (
          <section className="st-panel cxd-act" aria-labelledby="cxd-act-title">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-act-title">
                {mode === 'approve' ? 'Approve this cancellation' : mode === 'decline' ? 'Decline this cancellation' : 'Record the refund'}
              </h2>
            </div>
            <div className="st-panel__body">
              {errors.form ? (
                <p className="st-field__error cxd-act__error" role="alert">
                  <AlertIcon />
                  {errors.form}
                </p>
              ) : null}
              {mode === 'approve' ? (
                <form className="cxd-form" onSubmit={approve}>
                  <p className="cxd-form__q">The seats free at once and the ticket shows Cancelled.</p>
                  <Field id="cxd-amt" label="Refund in rupees" error={errors.amount} hint={`Quoted ${formatRupees(c.quotedPaise)} by the ${c.percent} % tier. Change it only with a note.`}>
                    {(p) => <input {...p} autoFocus className="st-input st-input--short" inputMode="numeric" autoComplete="off" maxLength={9} value={amount} onChange={(e) => setAmount(e.target.value)} />}
                  </Field>
                  {changedNow || errors.note ? (
                    <Field id="cxd-note" label="Why the amount changed" error={errors.note}>
                      {(p) => <textarea {...p} className="st-input" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
                    </Field>
                  ) : null}
                  <div className="cxd-form__acts">
                    <Button type="submit" variant="primary" loading={busy}>
                      Approve and free the seats
                    </Button>
                    {cancelBtn}
                  </div>
                </form>
              ) : null}
              {mode === 'decline' ? (
                <form className="cxd-form" onSubmit={decline}>
                  <Field id="cxd-why" label="Why decline" error={errors.reason} hint="The customer reads this on their ticket.">
                    {(p) => <textarea {...p} autoFocus className="st-input" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
                  </Field>
                  <div className="cxd-form__acts">
                    <Button type="submit" variant="danger" loading={busy}>
                      Decline
                    </Button>
                    {cancelBtn}
                  </div>
                </form>
              ) : null}
              {mode === 'refund' ? (
                <form className="cxd-form" onSubmit={refund}>
                  <p className="cxd-form__q">
                    Pay {formatRupees(c.refundPaise)} back by UPI to{' '}
                    <a className="dk-tel" href={`tel:${c.phone}`}>
                      <PhoneIcon />
                      <span>{formatPhone(c.phone)}</span>
                    </a>
                  </p>
                  <Field id="cxd-utr" label="UPI reference" optional error={errors.utr} hint="The 12-digit number from your UPI app.">
                    {(p) => <input {...p} autoFocus className="st-input st-input--mono" inputMode="numeric" autoComplete="off" maxLength={20} value={utr} onChange={(e) => setUtr(e.target.value)} />}
                  </Field>
                  <div className="cxd-form__acts">
                    <Button type="submit" variant="primary" icon={CheckIcon} loading={busy}>
                      Refund paid
                    </Button>
                    {cancelBtn}
                  </div>
                </form>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>

      <div className="bd-grid">
        <div className="bd-main">
          <section className="st-panel" aria-labelledby="cxd-trip">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-trip">
                Trip
              </h2>
              <p className="st-panel__meta">
                {b.trip.busCode}, {b.trip.routeName}
                {b.trip.status === 'cancelled' ? ', trip cancelled' : ''}
              </p>
            </div>
            <ol className="bd-journey">
              {[b.board, b.drop].map((s, i) => (
                <li key={i} className="bd-stop">
                  <span className="bd-stop__time">{formatIstTime(asDate(s.at))}</span>
                  <span className="bd-stop__where">
                    <span className="bd-stop__city">{s.city}</span>
                    <span className="bd-stop__point">
                      {s.point ? `${s.point}, ` : ''}
                      {formatIstDate(asDate(s.at))}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="st-panel" aria-labelledby="cxd-people">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-people">
                Passengers and seats
              </h2>
            </div>
            {b.passengers.length ? (
              <ul className="bd-people">
                {b.passengers.map((p) => (
                  <li key={p.id} className="bd-person">
                    <p className="bd-person__name">
                      {p.name || 'No name given'}{' '}
                      <span className="bd-person__meta">
                        {p.age}, {genderWord(p.gender)}
                      </span>
                    </p>
                    {p.items.length ? (
                      <ul className="bd-seats">
                        {p.items.map((i) => (
                          <li key={`${i.seatLabel}-${i.fromSeq}`} className="bd-seat">
                            <span className="bd-seat__label">{i.seatLabel}</span>
                            <span className="bd-seat__what">
                              {CLASS_WORDS[i.seatClass]}, {i.fromCity} to {i.toCity}
                            </span>
                            <span className="bd-seat__fare">{i.isExtra ? 'Extra seat' : formatRupees(i.farePaise)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="bd-muted">{c.status === 'approved' || c.status === 'refunded' ? 'Seat freed when it was cancelled.' : 'No seat.'}</p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="st-panel__body">
                <p className="bd-muted">No passenger names on this booking. Seats: {c.seats.join(', ') || 'none'}.</p>
              </div>
            )}
          </section>

          <section className="st-panel" aria-labelledby="cxd-history">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-history">
                What happened
              </h2>
            </div>
            <div className="st-panel__body">
              <Timeline events={timeline} />
            </div>
          </section>
        </div>

        <aside className="bd-side">
          <section className="st-panel" aria-labelledby="cxd-money">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-money">
                {c.status === 'refunded' ? 'Refunded' : c.status === 'declined' ? 'Refund' : 'Refund due'}
              </h2>
              <p className="bd-amount">{c.status === 'declined' ? 'None' : formatRupees(c.refundPaise)}</p>
            </div>
            <div className="st-panel__body">
              <dl className="bd-facts cxd-money">
                <div>
                  <dt>Amount paid</dt>
                  <dd>
                    <span className="bd-mono">{formatRupees(c.totalPaise)}</span>
                    {b.confirmedAt ? `, ${formatIstDateTime(asDate(b.confirmedAt))}` : ''}
                  </dd>
                </div>
                <div>
                  <dt>Paid to</dt>
                  <dd className="bd-wrap">{paidTo ? `${paidTo.vpa} (${paidTo.payee})` : 'Marked paid by staff'}</dd>
                </div>
                <div>
                  <dt>UPI reference</dt>
                  <dd className="bd-mono">{b.utr ?? 'None recorded'}</dd>
                </div>
                <div>
                  <dt>Tier</dt>
                  <dd>
                    {c.percent} % back, asked {c.hoursBefore >= 0 ? `${c.hoursBefore} h before boarding` : 'after boarding'}
                  </dd>
                </div>
                <div>
                  <dt>Quoted refund</dt>
                  <dd className="bd-mono">{formatRupees(c.quotedPaise)}</dd>
                </div>
                {adjusted ? (
                  <div>
                    <dt>Changed to</dt>
                    <dd>
                      <span className="bd-mono">{formatRupees(c.refundPaise)}</span>
                      {c.decisionNote ? <span className="cxd-note">{c.decisionNote}</span> : null}
                    </dd>
                  </div>
                ) : null}
                {c.status === 'refunded' ? (
                  <div>
                    <dt>Refund paid</dt>
                    <dd>
                      {c.refundPaise === 0 ? 'Nothing to refund' : `${formatRupees(c.refundPaise)}${c.refundedAt ? `, ${formatIstDateTime(asDate(c.refundedAt))}` : ''}`}
                      {c.refundedBy ? `, ${c.refundedBy}` : ''}
                      {c.refundPaise > 0 ? <span className="cxd-note bd-mono">UPI reference {c.refundUtr ?? 'not recorded'}</span> : null}
                    </dd>
                  </div>
                ) : null}
                {reversal ? (
                  <div>
                    <dt>Agent commission</dt>
                    <dd>
                      {formatRupees(reversal.amountPaise)} taken back from {reversal.agent}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </section>

          <section className="st-panel" aria-labelledby="cxd-why">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-why">
                Reason
              </h2>
            </div>
            <div className="st-panel__body cxd-why">
              <p className={c.reason ? 'cxd-why__text' : 'bd-muted'}>{c.reason ?? 'No reason given.'}</p>
              <p className="cxd-why__meta">
                Asked by {c.requestedBy.name} ({ROLE_LABEL[c.requestedBy.role].toLowerCase()}), {formatIstDateTime(asDate(c.requestedAt))}
                {c.status === 'requested' ? `. Boards ${formatIstDate(boardAt)}, ${formatIstTime(boardAt)}.` : '.'}
              </p>
              {c.status === 'declined' ? (
                <p className="cxd-why__meta">
                  Declined{c.decidedBy ? ` by ${c.decidedBy}` : ''}
                  {c.decidedAt ? `, ${formatIstDateTime(asDate(c.decidedAt))}` : ''}
                  {c.decisionNote ? `: ${c.decisionNote}` : '.'}
                </p>
              ) : c.decidedAt ? (
                <p className="cxd-why__meta">
                  Approved{c.decidedBy ? ` by ${c.decidedBy}` : ''}, {formatIstDateTime(asDate(c.decidedAt))}.
                </p>
              ) : null}
            </div>
          </section>

          <section className="st-panel" aria-labelledby="cxd-booking">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cxd-booking">
                Booking
              </h2>
            </div>
            <div className="st-panel__body cxd-links">
              <a className="dk-tel" href={`tel:${c.phone}`}>
                <PhoneIcon />
                <span>{formatPhone(c.phone)}</span>
              </a>
              <div className="cxd-links__btns">
                <Button href={`${base}/bookings/${c.bookingId}`}>Booking page</Button>
                <Button href={`/t/${c.token}`} icon={TicketIcon}>
                  Ticket
                </Button>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
