'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertIcon, PhoneIcon, PlusIcon, SeatIcon, TicketIcon } from '@/components/icons';
import { cleanUtr } from '@/lib/domain/booking';
import { GENDERS } from '@/lib/domain/enquiry';
import { formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { addSeatAction, confirmBookingAction, releaseHoldAction, type BookingErrors } from '@/lib/server/booking-actions';
import type { BookingDetail as Detail } from '@/lib/server/bookings';
import Badge from '../Badge';
import Button from '../Button';
import { Field } from '../Field';
import PageHeader from '../PageHeader';
import { toast } from '../Toast';
import HoldTimer from '../desk/HoldTimer';
import PayButton from '../pay/PayButton';
import { CHANNEL, StatusBadge } from './BookingList';
import BookingTimeline from './BookingTimeline';

/* One booking: the journey, each passenger with their seats, the payment and the contact, what
   happened, and what can be done now. A live hold takes "Payment received" (with the UPI
   reference), lets the hold go, or adds a seat for a passenger; a hold that ran out can still be
   paid for while its seats are free. A ticketed booking opens its ticket. Every failure keeps what
   was typed and says what to do. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const CLASS_WORDS = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;
const genderWord = (g: string) => GENDERS.find((x) => x.id === g)?.label ?? g;

async function call<T>(run: () => Promise<T>): Promise<T | { ok: false; errors: BookingErrors }> {
  try {
    return await run();
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

export default function BookingDetail({ booking: b, area, cancel }: { booking: Detail; area: 'admin' | 'team' | 'conductor'; cancel?: React.ReactNode }) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [utr, setUtr] = useState('');
  const [errors, setErrors] = useState<BookingErrors>({});
  // the Add a seat form keeps its own problems, apart from the payment's
  const [addErrors, setAddErrors] = useState<BookingErrors>({});
  const [busy, setBusy] = useState<'pay' | 'let' | 'add' | null>(null);
  const [adding, setAdding] = useState(false);
  const [add, setAdd] = useState({ passengerId: b.passengers[0]?.id ?? 0, label: '', fromSeq: b.board.seq, toSeq: b.drop.seq });
  const base = area === 'admin' ? '/admin' : area === 'team' ? '/team' : '/conductor';
  const live = b.status === 'held' && b.holdExpiresAt !== null && new Date(b.holdExpiresAt).getTime() > Date.now();
  const payable = b.status === 'held' || b.status === 'expired';
  const waiting = b.requests.some((r) => r.status === 'pending');
  const partStops = b.stops.filter((s) => s.seq >= b.board.seq && s.seq <= b.drop.seq);

  const refresh = () => startRefresh(() => router.refresh());

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    const u = cleanUtr(utr);
    if (!u.ok) return setErrors({ utr: u.error });
    setBusy('pay');
    setErrors({});
    const r = await call(() => confirmBookingAction(b.id, { utr: utr.trim() || null }));
    setBusy(null);
    if (!r.ok) return setErrors(r.errors);
    toast(`Ticket issued: ${r.code}`);
    setUtr('');
    // the ticket, fresh: it prints out of the slot once
    window.location.assign(`/t/${r.ticketToken}?new=1`);
  }

  async function letGo() {
    setBusy('let');
    setErrors({});
    const r = await call(() => releaseHoldAction(b.id));
    setBusy(null);
    if (!r.ok) return setErrors(r.errors);
    toast(`${b.code} let go. Its seats are free again.`, 'info');
    refresh();
  }

  async function addSeat(event: React.FormEvent) {
    event.preventDefault();
    if (!add.label.trim()) return setAddErrors({ seats: 'Type the seat, like S12 or L3.' });
    setBusy('add');
    setAddErrors({});
    const r = await call(() => addSeatAction(b.id, add.passengerId, { label: add.label.trim().toUpperCase(), fromSeq: add.fromSeq, toSeq: add.toSeq }));
    setBusy(null);
    if (!r.ok) return setAddErrors(r.errors);
    toast(`${add.label.trim().toUpperCase()} added to ${b.code}`);
    setAdding(false);
    setAdd({ ...add, label: '' });
    refresh();
  }

  const general = errors.form;

  return (
    <div className="sf-page bd-page">
      <PageHeader
        title={b.code}
        description={
          <>
            {b.board.city} to {b.drop.city}, {formatIstDate(b.board.at)} <StatusBadge status={b.status} />
          </>
        }
        actions={
          <>
            <Button href={`${base}/trips/${b.trip.id}`} icon={SeatIcon}>
              Trip desk
            </Button>
            {b.status === 'confirmed' ? (
              <Button href={`/t/${b.ticketToken}`} icon={TicketIcon} variant="primary">
                Open ticket
              </Button>
            ) : null}
          </>
        }
      />

      {general ? (
        <div className="dk-alert bd-alert" role="alert">
          <AlertIcon />
          <p>{general}</p>
        </div>
      ) : null}

      <div className="bd-grid">
        <div className="bd-main">
          <section className="st-panel" aria-labelledby="bd-journey">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="bd-journey">
                Journey
              </h2>
              <p className="st-panel__meta">
                {b.trip.busCode}, {b.trip.routeName}
                {b.trip.status === 'cancelled' ? ', trip cancelled' : ''}
              </p>
            </div>
            <ol className="bd-journey">
              {[b.board, b.drop].map((s, i) => (
                <li key={i} className="bd-stop">
                  <span className="bd-stop__time">{formatIstTime(s.at)}</span>
                  <span className="bd-stop__where">
                    <span className="bd-stop__city">{s.city}</span>
                    <span className="bd-stop__point">
                      {s.point}, {formatIstDate(s.at)}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="st-panel" aria-labelledby="bd-people">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="bd-people">
                Passengers and seats
              </h2>
              {live ? (
                <Button size="sm" variant="ghost" icon={PlusIcon} aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
                  Add a seat
                </Button>
              ) : null}
            </div>
            <ul className="bd-people">
              {b.passengers.map((p) => (
                <li key={p.id} className="bd-person">
                  <p className="bd-person__name">
                    {p.name}{' '}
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
                            {i.isQuota ? <Badge tone="plain">Quota</Badge> : null}
                          </span>
                          <span className="bd-seat__fare">{i.isExtra ? 'Extra seat' : formatRupees(i.farePaise)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="bd-muted">No seat yet.</p>
                  )}
                </li>
              ))}
            </ul>
            {b.requests.length ? (
              <ul className="bd-asks">
                {b.requests.map((r) => (
                  <li key={r.seatLabel}>
                    <Badge tone={r.status === 'pending' ? 'warning' : r.status === 'approved' ? 'success' : 'neutral'}>
                      {r.status === 'pending' ? 'With the conductor' : r.status === 'approved' ? 'Approved' : r.status === 'declined' ? 'Declined' : 'Lapsed'}
                    </Badge>{' '}
                    {r.seatLabel}, free from {r.freeFromCity} to {r.freeToCity}
                  </li>
                ))}
              </ul>
            ) : null}
            {adding && live ? (
              <form className="bd-add" onSubmit={addSeat}>
                <div className="bd-add__grid">
                  <Field id="bd-add-who" label="For" error={addErrors.passenger}>
                    {(c) => (
                      <select {...c} className="st-select" value={add.passengerId} onChange={(e) => setAdd({ ...add, passengerId: Number(e.target.value) })}>
                        {b.passengers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field id="bd-add-seat" label="Seat" error={addErrors.seats}>
                    {(c) => (
                      <input
                        {...c}
                        className="st-input bd-add__seat"
                        autoComplete="off"
                        maxLength={8}
                        placeholder="L3"
                        value={add.label}
                        onChange={(e) => setAdd({ ...add, label: e.target.value.toUpperCase() })}
                      />
                    )}
                  </Field>
                  <Field id="bd-add-from" label="From">
                    {(c) => (
                      <select {...c} className="st-select" value={add.fromSeq} onChange={(e) => setAdd({ ...add, fromSeq: Number(e.target.value) })}>
                        {partStops.slice(0, -1).map((s) => (
                          <option key={s.seq} value={s.seq}>
                            {s.city}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field id="bd-add-to" label="To">
                    {(c) => (
                      <select {...c} className="st-select" value={add.toSeq} onChange={(e) => setAdd({ ...add, toSeq: Number(e.target.value) })}>
                        {partStops.slice(1).map((s) => (
                          <option key={s.seq} value={s.seq} disabled={s.seq <= add.fromSeq}>
                            {s.city}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                </div>
                {addErrors.form ? (
                  <p className="st-field__error" role="alert">
                    <AlertIcon />
                    {addErrors.form}
                  </p>
                ) : null}
                <div className="bd-add__actions">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setAdding(false);
                      setAddErrors({});
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" loading={busy === 'add'}>
                    Add seat
                  </Button>
                </div>
              </form>
            ) : null}
          </section>

          <section className="st-panel" aria-labelledby="bd-history">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="bd-history">
                What happened
              </h2>
            </div>
            <div className="st-panel__body">
              <BookingTimeline events={b.events} />
            </div>
          </section>
        </div>

        <aside className="bd-side">
          {cancel}
          <section className="st-panel" aria-labelledby="bd-pay">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="bd-pay">
                Payment
              </h2>
              <p className="bd-amount">{formatRupees(b.totalPaise)}</p>
            </div>
            <div className="st-panel__body bd-pay">
              <dl className="bd-facts">
                {b.surchargePercent ? (
                  <div>
                    <dt>Surcharge</dt>
                    <dd>
                      {b.surchargeName ?? 'Surcharge'} +{b.surchargePercent}%
                    </dd>
                  </div>
                ) : null}
                {b.confirmedAt ? (
                  <div>
                    <dt>Paid</dt>
                    <dd>
                      {formatIstDateTime(new Date(b.confirmedAt))}
                      {b.confirmedBy ? `, ${b.confirmedBy}` : ''}
                    </dd>
                  </div>
                ) : null}
                {b.utr ? (
                  <div>
                    <dt>UPI reference</dt>
                    <dd className="bd-mono">{b.utr}</dd>
                  </div>
                ) : null}
              </dl>

              {b.status === 'held' && b.holdExpiresAt ? <HoldTimer expiresAt={b.holdExpiresAt} onExpire={refresh} /> : null}
              {live && !waiting ? <PayButton bookingId={b.id} code={b.code} /> : null}
              {b.status === 'expired' ? <p className="bd-muted">The hold ran out. It can still be paid for while its seats are free.</p> : null}
              {b.status === 'released' ? <p className="bd-muted">Not paid. The hold was let go and its seats went back on sale.</p> : null}
              {b.status === 'cancelled' && !b.confirmedAt ? <p className="bd-muted">Not paid. Cancelled before any payment.</p> : null}

              {payable && !waiting ? (
                <form className="bd-payform" onSubmit={pay}>
                  {errors.seats ? (
                    <p className="st-field__error">
                      <AlertIcon />
                      {errors.seats}
                    </p>
                  ) : null}
                  <Field id="bd-utr" label="UPI reference" optional hint="The 12-digit number on the payment screenshot." error={errors.utr}>
                    {(c) => <input {...c} className="st-input st-input--mono" inputMode="numeric" autoComplete="off" maxLength={20} value={utr} onChange={(e) => setUtr(e.target.value)} />}
                  </Field>
                  <Button type="submit" variant="primary" loading={busy === 'pay'} disabled={busy !== null}>
                    Payment received
                  </Button>
                </form>
              ) : null}
              {payable && waiting ? <p className="bd-muted">A seat is with the conductor. Take the payment once they decide.</p> : null}
              {live ? (
                <Button variant="ghost" onClick={letGo} loading={busy === 'let'} disabled={busy !== null}>
                  Let the hold go
                </Button>
              ) : null}
            </div>
          </section>

          <section className="st-panel" aria-labelledby="bd-contact">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="bd-contact">
                Contact
              </h2>
            </div>
            <div className="st-panel__body">
              <dl className="bd-facts">
                <div>
                  <dt>Mobile</dt>
                  <dd>
                    <a className="dk-tel" href={`tel:${b.phone}`}>
                      <PhoneIcon />
                      <span>{formatPhone(b.phone)}</span>
                    </a>
                  </dd>
                </div>
                {b.email ? (
                  <div>
                    <dt>Email</dt>
                    <dd className="bd-wrap">{b.email}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Sold by</dt>
                  <dd>
                    {b.bookedBy} ({CHANNEL[b.channel].toLowerCase()}), {formatIstDateTime(new Date(b.createdAt))}
                  </dd>
                </div>
                {b.agent ? (
                  <div>
                    <dt>Referred by</dt>
                    <dd>{b.agent.name}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
