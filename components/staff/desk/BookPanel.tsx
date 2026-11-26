'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { AlertIcon, ChevronRightIcon } from '@/components/icons';
import { cleanUtr } from '@/lib/domain/booking';
import { AGE_WRONG, GENDER_MISSING, NAME_MISSING } from '@/lib/domain/enquiry';
import { formatRupees } from '@/lib/format';
import { holdSeatsAction, releaseHoldAction, type BookingErrors } from '@/lib/server/booking-actions';
import { heldRequestsAction } from '@/lib/server/request-actions';
import Button from '../Button';
import { Field } from '../Field';
import { toast } from '../Toast';
import AgentPicker, { type AgentOption } from './AgentPicker';
import { deskConfirmAction } from './desk-actions';
import DeskSteps, { type DeskStep } from './DeskSteps';
import { routeErrors } from './errors';
import HoldTimer from './HoldTimer';
import PayButton from '../pay/PayButton';
import PassengerRows, { type PassengerDraft, type PickedRow } from './PassengerRows';
import TicketShown, { type IssuedTicket } from './TicketShown';

/* The desk's booking panel, the same five steps for every role (DeskSteps): 1 pick seats on the map
   (each becomes a passenger row), 2 the passengers and the contact phone (needed), an email and who
   referred them (both optional), 3 "Hold seats" (the timer runs), 4 the payment: send a pay link,
   then record it by its UPI reference, or, for the trip's conductor on board, "Cash received",
   5 "Confirm booking", which stays off until the payment is recorded and issues the ticket. The
   ticket then shows here with its QR code, to show the passenger, and Share.

   On a wide screen it sits beside the map. On a phone it is a sheet at the bottom of the screen:
   the total and the primary button always show, and the rest opens over the map when needed. A
   failed save keeps everything typed; a refusal that names a seat goes on that seat's row. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const UTR_NEEDED = 'Type the 12-digit UPI reference from the payment screen.';
const RECORD_FIRST = 'Record the payment first: the UPI reference, or Cash received.';
const PHONE_QUERY = '(max-width: 1023.98px)';

export type DeskPrefill = {
  enquiryId?: number;
  phone?: string;
  email?: string;
  passengers?: { name: string; age: number | string; gender: string }[];
  /** Seat labels to pick at once (those still sellable). */
  seats?: string[];
  /** "Referred by" to start with: the agent whose enquiry this is. */
  agentId?: number;
};

type Held = {
  bookingId: number;
  code: string;
  holdExpiresAt: string;
  totalPaise: number;
  seats: string[];
  /** Seats still with the conductor. */
  requests: { label: string; freeFromCity: string; freeToCity: string }[];
  /** Seats the conductor (or the team, once it went to them) has answered: approved ones are ready for payment. */
  answered: { label: string; approved: boolean }[];
};
/** How often the panel asks whether the conductor has answered. */
const ANSWER_POLL_MS = 10_000;
/** One seat as the desk sends it to holdSeats. */
type HoldSeat = { label: string; passenger: number; fromSeq?: number; toSeq?: number; partly?: { fromSeq: number; toSeq: number } };
type Done = IssuedTicket;
type Method = 'upi' | 'cash' | '';

async function call<T>(run: () => Promise<T>): Promise<T | { ok: false; errors: BookingErrors }> {
  try {
    return await run();
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

export default function BookPanel({
  tripId,
  fromSeq,
  toSeq,
  partWords,
  rows,
  agents,
  canAskConductor,
  windowOpen,
  maxSeats,
  surcharge,
  prefill,
  bookingHref,
  onRowsChange,
  onBooked,
  onRefresh,
  onPhase,
  onSheet,
  secondOptions,
  fareOf,
  canTakeCash = false,
  holdOnly = false,
}: {
  tripId: number;
  fromSeq: number;
  toSeq: number;
  /** "Chennai to Madurai" */
  partWords: string;
  rows: PickedRow[];
  agents: AgentOption[];
  canAskConductor: boolean;
  windowOpen: boolean;
  /** The most seats one booking may have (Settings: staffMaxSeats). */
  maxSeats: number;
  surcharge: { percent: number; name: string | null };
  prefill?: DeskPrefill;
  bookingHref: (id: number) => string;
  onRowsChange: (rows: PickedRow[]) => void;
  /** Seats were held or sold: the picks are cleared. */
  onBooked: () => void;
  /** The map changed under us (a seat was taken): read it again. */
  onRefresh: () => void;
  /** Picking more seats only makes sense on a new booking: the desk locks the map otherwise. */
  onPhase?: (phase: 'form' | 'held' | 'done') => void;
  /** The panel shows (seats picked, a booking under way, or an error to read): the page makes room for it. */
  onSheet?: (shown: boolean) => void;
  /** The trip's own conductor: the seats he may give for a piece of the rest of the way. */
  secondOptions?: (fromSeq: number, toSeq: number, own: string) => { label: string; classWords: string }[];
  /** A seat's fare for the part (the desk's map), for the dearer-seat total of the conductor's split rows. */
  fareOf?: (label: string) => number | null;
  /** The trip's own conductor, on board: a payment can be recorded as cash in hand, with no UPI reference. */
  canTakeCash?: boolean;
  /** The booking stops at the hold: no payment step and no Confirm here (the team's enquiry workspace checks the payment in its own card). */
  holdOnly?: boolean;
}) {
  const uid = useId();
  const [phone, setPhone] = useState(prefill?.phone ?? '');
  const [email, setEmail] = useState(prefill?.email ?? '');
  const [agentId, setAgentId] = useState<number | null>(prefill?.agentId ?? null);
  const [method, setMethod] = useState<Method>('');
  const [utr, setUtr] = useState('');
  const [errors, setErrors] = useState<BookingErrors>({});
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState<Held | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [open, setOpen] = useState(false);
  const [phoneView, setPhoneView] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const sync = () => setPhoneView(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // wide screens: the panel never runs past the bottom of the window, so its total and button show
  // before it sticks under the top bar too
  useEffect(() => {
    if (phoneView) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      const el = formRef.current;
      if (!el) return;
      const top = Math.max(el.getBoundingClientRect().top, 0);
      el.style.setProperty('--dk-avail', `${Math.max(320, window.innerHeight - top - 16)}px`);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, [phoneView]);

  // the seats picked changed: passenger errors (kept by row position) no longer point at the right row;
  // a seat's refusal stays on its row, or, when that seat was taken off the list, moves to the panel's alert
  const labelKey = rows.map((r) => r.label).join(',');
  useEffect(() => {
    const labels = labelKey ? labelKey.split(',') : [];
    setErrors((e) => {
      const next: BookingErrors = {};
      let changed = false;
      let moved = false;
      for (const [k, v] of Object.entries(e)) {
        if (k.startsWith('passenger.')) changed = true;
        else if (k.startsWith('seat.') && !labels.includes(k.slice(5))) {
          next.seats = v;
          changed = moved = true;
        } else next[k] = v;
      }
      // a fresh pick after a seat was taken off: that old refusal has been read
      if (!moved && labels.length > 0 && next.seats) {
        delete next.seats;
        changed = true;
      }
      return changed ? next : e;
    });
  }, [labelKey]);



  // the passenger pays one fare, for the dearer of their seats (as the server works it out)
  const fareFor = (r: PickedRow): number | null => {
    const seconds = r.partly && !canAskConductor ? r.second.map((p) => (p.label ? (fareOf?.(p.label) ?? null) : null)) : [];
    const all = [r.farePaise, ...seconds].filter((f): f is number => f !== null);
    return all.length ? Math.max(...all) : null;
  };
  const total = rows.reduce((n, r) => n + (fareFor(r) ?? 0), 0);
  const phase: 'form' | 'held' | 'done' = done ? 'done' : held ? 'held' : 'form';
  const hasWork = phase !== 'form' || rows.length > 0;
  const general = errors.form ?? errors.seats ?? errors.passengers ?? errors.enquiryId;
  // the sheet stays up while it has something to say (a seat taken off the list after a refusal)
  const showPanel = hasWork || Boolean(general);
  // step 4: the payment is recorded once a UPI reference reads right, or the conductor chose cash
  const utrCheck = cleanUtr(utr);
  // said while typing only once it can no longer be right (a letter, or more than 12 digits); a
  // short one is said when Confirm is pressed
  const utrDigits = utr.replace(/[\s-]/g, '');
  const utrProblem = utrCheck.ok || (!/\D/.test(utrDigits) && utrDigits.length < 12) ? null : utrCheck.error;
  const waitingOnConductor = (held?.requests.length ?? 0) > 0;
  const recorded = phase === 'held' && !waitingOnConductor && (method === 'cash' ? canTakeCash : method === 'upi' && utrCheck.ok && utrCheck.utr !== null);
  const step: DeskStep = phase === 'done' || (phase === 'held' && holdOnly) ? 6 : phase === 'held' ? (recorded ? 5 : 4) : rows.length > 0 ? 2 : 1;

  // phones: the sheet's height on the page, so the page can scroll anything (a focused seat, the last
  // row) clear of it
  useEffect(() => {
    const root = document.documentElement;
    const el = asideRef.current;
    if (!phoneView || !el || typeof ResizeObserver === 'undefined') {
      root.style.removeProperty('--dk-sheet-h');
      return;
    }
    const measure = () => root.style.setProperty('--dk-sheet-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    // now, and whenever it changes size (opened, closed, a row added, an error shown)
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--dk-sheet-h');
    };
  }, [phoneView, open, showPanel]);
  useEffect(() => {
    onPhase?.(phase);
    // each step starts at its top: the timer, then the ticket's code
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [phase, onPhase]);
  useEffect(() => {
    onSheet?.(showPanel);
  }, [showPanel, onSheet]);

  // while a seat waits on the conductor: ask now and then whether he has answered, and say so
  const waitingOn = held?.requests.map((r) => r.label).join(',') ?? '';
  useEffect(() => {
    if (!held || !waitingOn) return;
    let stop = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      let r: Awaited<ReturnType<typeof heldRequestsAction>>;
      try {
        r = await heldRequestsAction(held.bookingId);
      } catch {
        return;
      }
      if (stop || !r.ok) return;
      const now = new Map(r.requests.map((q) => [q.label, q.status]));
      const decided = held.requests.filter((q) => now.get(q.label) && now.get(q.label) !== 'pending');
      if (decided.length === 0) return;
      for (const q of decided) {
        const st = now.get(q.label);
        if (st === 'approved') toast(`${q.label} approved. ${held.code} is ready for payment.`);
        else if (st === 'declined') toast(`${q.label} was declined. Open the booking to pick another seat.`, 'info');
      }
      setHeld((h) =>
        h && h.bookingId === held.bookingId
          ? {
              ...h,
              totalPaise: r.totalPaise,
              holdExpiresAt: r.holdExpiresAt ?? h.holdExpiresAt,
              requests: h.requests.filter((q) => now.get(q.label) === 'pending'),
              answered: [...h.answered, ...decided.filter((q) => now.get(q.label) !== 'lapsed').map((q) => ({ label: q.label, approved: now.get(q.label) === 'approved' }))],
            }
          : h,
      );
      // the map shows the second seat (or the freed one) now
      onRefresh();
    };
    const t = window.setInterval(ask, ANSWER_POLL_MS);
    document.addEventListener('visibilitychange', ask);
    return () => {
      stop = true;
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [held, waitingOn, onRefresh]);
  const sheetOpen = !phoneView || open;

  function fail(next: BookingErrors) {
    setErrors(next);
    setOpen(true);
    // the first problem gets focus once it is on screen: a field, a seat row, or the panel's alert
    window.setTimeout(() => {
      const key = Object.keys(next)[0];
      const p = /^passenger\.(\d+)\.(name|age|gender)$/.exec(key ?? '');
      const target =
        (p ? document.getElementById(`dk-p${p[1]}-${p[2]}`) : null) ??
        (key?.startsWith('seat.') ? document.getElementById(`dk-seat-${key.slice(5)}-error`) : null) ??
        (key === 'phone' || key === 'email' || key === 'utr' || key === 'agentId' ? document.getElementById(`${uid}-${key}`) : null) ??
        alertRef.current;
      target?.focus?.();
      target?.scrollIntoView?.({ block: 'center' });
    }, 0);
  }

  function check(): BookingErrors {
    const e: BookingErrors = {};
    rows.forEach((r, i) => {
      if (!r.passenger.name.trim()) e[`passenger.${i}.name`] = NAME_MISSING;
      const age = Number(r.passenger.age);
      if (!r.passenger.age || !Number.isInteger(age) || age < 1 || age > 120) e[`passenger.${i}.age`] = AGE_WRONG;
      if (!r.passenger.gender) e[`passenger.${i}.gender`] = GENDER_MISSING;
      if (r.partly && canAskConductor && !r.sendToConductor) {
        e[`seat.${r.label}`] = `Tick “Send to the conductor” for ${r.label}, or remove it and pick another seat.`;
      }
      const missing = r.partly && !canAskConductor ? r.second.find((p) => !p.label) : undefined;
      if (missing) e[`seat.${r.label}`] = `Pick a seat for ${missing.fromCity} to ${missing.toCity} too, or remove ${r.label}.`;
    });
    if (!phone.trim()) e.phone = 'Type the passenger’s mobile number. The ticket goes there.';
    return e;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (phase === 'held') return holdOnly ? undefined : confirm();
    if (rows.length === 0) return;
    if (phoneView && !open) {
      setOpen(true);
    }
    const problems = check();
    if (Object.keys(problems).length) return fail(problems);
    setBusy(true);
    setErrors({});
    const labels = rows.map((r) => r.label);
    const result = await call(() =>
      holdSeatsAction({
        tripId,
        fromSeq,
        toSeq,
        passengers: rows.map((r) => ({ name: r.passenger.name, age: Number(r.passenger.age), gender: r.passenger.gender })),
        seats: rows.flatMap((r, i): HoldSeat[] =>
          r.partly && !canAskConductor && r.second.length
            ? // the trip's conductor: this seat for its free run, the second seat for the rest
              [{ label: r.label, passenger: i, fromSeq: r.partly.fromSeq, toSeq: r.partly.toSeq }, ...r.second.map((p) => ({ label: p.label, passenger: i, fromSeq: p.fromSeq, toSeq: p.toSeq }))]
            : [{ label: r.label, passenger: i, ...(r.partly && r.sendToConductor ? { partly: { fromSeq: r.partly.fromSeq, toSeq: r.partly.toSeq } } : {}) }],
        ),
        phone,
        email: email.trim() || null,
        agentId,
        enquiryId: prefill?.enquiryId ?? null,
        // the payment is its own step, after the hold
        paid: null,
      }),
    );
    setBusy(false);
    if (!result.ok) {
      const routed = routeErrors(result.errors, 'form', labels);
      fail(routed.errors);
      // a seat someone else just took: the map shows it now
      if (routed.refresh) onRefresh();
      return;
    }
    const seatsDone = [...new Set(rows.flatMap((r) => [r.label, ...(r.partly && !canAskConductor ? r.second.map((p) => p.label) : [])]))];
    // the stop names the desk showed (a city with two stops says which)
    const asked = result.requests.map((q) => {
      const p = rows.find((r) => r.label === q.label)?.partly;
      return p ? { ...q, freeFromCity: p.fromCity, freeToCity: p.toCity } : q;
    });
    setHeld({ bookingId: result.bookingId, code: result.code, holdExpiresAt: result.holdExpiresAt ?? new Date().toISOString(), totalPaise: result.totalPaise, seats: seatsDone, requests: asked, answered: [] });
    toast(`${seatsDone.join(', ')} on hold as ${result.code}. Take the payment next.`);
    setUtr('');
    setMethod(canTakeCash ? '' : 'upi');
    // the payment step is next: on a phone the sheet opens on it
    setOpen(true);
    onBooked();
  }

  async function confirm() {
    if (!held) return;
    if (!recorded) {
      if (waitingOnConductor) return;
      const short = utrCheck.ok ? null : utrCheck.error;
      return fail(method === 'upi' || !canTakeCash ? { utr: short ?? UTR_NEEDED } : { form: RECORD_FIRST });
    }
    setBusy(true);
    setErrors({});
    const result = await call(() => deskConfirmAction(held.bookingId, method === 'cash' ? { method: 'cash' } : { method: 'upi', utr }));
    setBusy(false);
    if (!result.ok) {
      // no seat rows while held: a seat refusal stays for the panel's alert, and the map is read again
      const routed = routeErrors(result.errors, 'held', held.seats);
      fail(routed.errors);
      if (routed.refresh) onRefresh();
      return;
    }
    setDone({ bookingId: held.bookingId, code: result.code, ticketToken: result.ticketToken, ticketUrl: result.ticketUrl, qr: result.qr, seats: held.seats, totalPaise: held.totalPaise, cash: method === 'cash' });
    setHeld(null);
    setUtr('');
    setMethod('');
    setOpen(true);
    toast(`Booking confirmed. Ticket ${result.code} issued.`);
    onRefresh();
  }

  async function letGo() {
    if (!held) return;
    setBusy(true);
    const result = await call(() => releaseHoldAction(held.bookingId));
    setBusy(false);
    if (!result.ok) return fail(result.errors);
    toast(`${held.code} let go. ${held.seats.join(', ')} ${held.seats.length === 1 ? 'is' : 'are'} free again.`, 'info');
    setHeld(null);
    setErrors({});
    reset();
    onRefresh();
  }

  function reset() {
    setDone(null);
    setHeld(null);
    setPhone('');
    setEmail('');
    setAgentId(null);
    setMethod('');
    setUtr('');
    setErrors({});
    setOpen(false);
  }

  const seatCount = phase === 'form' ? rows.length : (held?.seats.length ?? done?.seats.length ?? 0);
  const shownTotal = phase === 'form' ? total : (held?.totalPaise ?? done?.totalPaise ?? 0);
  const summary = `${seatCount} ${seatCount === 1 ? 'seat' : 'seats'}`;
  const bodyId = `${uid}-body`;

  return (
    <aside ref={asideRef} className="dk-panel" data-has={showPanel || undefined} data-open={sheetOpen || undefined} aria-label="Booking">
      <form className="dk-panel__form" onSubmit={submit} noValidate ref={formRef}>
        <div className="dk-panel__head">
          <h2 className="dk-panel__title">{phase === 'held' ? `${held!.code} on hold` : phase === 'done' ? 'Ticket issued' : 'New booking'}</h2>
          <p className="dk-panel__part">{partWords}</p>
          {phoneView && showPanel ? (
            <button type="button" className="dk-panel__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
              <span>{open ? 'Hide details' : phase === 'form' ? 'Passenger details' : phase === 'held' ? 'Payment' : 'Ticket'}</span>
              <ChevronRightIcon />
            </button>
          ) : null}
          <DeskSteps step={step} upTo={holdOnly ? 3 : 5} />
        </div>

        <div className="dk-panel__body" id={bodyId} ref={bodyRef} hidden={!sheetOpen}>
          {general ? (
            <div className="dk-alert" role="alert" tabIndex={-1} ref={alertRef}>
              <AlertIcon />
              <p>{general}</p>
            </div>
          ) : null}

          {phase === 'form' ? (
            rows.length === 0 ? (
              <div className="dk-empty">
                <p className="dk-empty__title">{windowOpen ? 'Pick seats on the map' : 'Sales are closed for this part'}</p>
                <p className="dk-empty__text">
                  {windowOpen
                    ? `Each seat gets a row for its passenger. Up to ${maxSeats} ${maxSeats === 1 ? 'seat' : 'seats'} in one booking.`
                    : 'Press a seat to see who is on it.'}
                </p>
              </div>
            ) : (
              <>
                <PassengerRows
                  rows={rows}
                  errors={errors}
                  canAskConductor={canAskConductor}
                  disabled={busy}
                  onChange={(i, p: PassengerDraft) => onRowsChange(rows.map((r, k) => (k === i ? { ...r, passenger: p } : r)))}
                  onSend={(label, send) => onRowsChange(rows.map((r) => (r.label === label ? { ...r, sendToConductor: send } : r)))}
                  onRemove={(label) => onRowsChange(rows.filter((r) => r.label !== label))}
                  secondOptions={secondOptions}
                  fareFor={fareFor}
                  onSecond={(label, k, seat) => onRowsChange(rows.map((r) => (r.label === label ? { ...r, second: r.second.map((p, j) => (j === k ? { ...p, label: seat } : p)) } : r)))}
                />
                <div className="dk-contact">
                  <Field id={`${uid}-phone`} label="Mobile number" hint="The ticket is sent here." error={errors.phone}>
                    {(control) => (
                      <input {...control} className="st-input" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={phone} disabled={busy} onChange={(e) => setPhone(e.target.value)} />
                    )}
                  </Field>
                  <Field id={`${uid}-email`} label="Email" optional error={errors.email}>
                    {(control) => (
                      <input {...control} className="st-input" type="email" inputMode="email" autoComplete="off" maxLength={191} value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} />
                    )}
                  </Field>
                  <AgentPicker id={`${uid}-agentId`} agents={agents} value={agentId} error={errors.agentId} onChange={setAgentId} />
                </div>
                <p className="dk-next">{holdOnly ? 'Next: hold the seats. The payment is checked after, while the timer runs.' : 'Next: hold the seats. Payment comes after, while the timer runs.'}</p>
              </>
            )
          ) : null}

          {phase === 'held' && held ? (
            <div className="dk-held">
              <HoldTimer expiresAt={held.holdExpiresAt} />
              <p className="dk-held__seats">
                {held.seats.join(', ')} for {partWords}
              </p>
              {held.requests.length ? (
                <ul className="dk-held__asks">
                  {held.requests.map((r) => (
                    <li key={r.label}>
                      {r.label} is with the conductor (free from {r.freeFromCity} to {r.freeToCity}). Take the payment once they decide.
                    </li>
                  ))}
                </ul>
              ) : null}
              {held.answered.length ? (
                <ul className="dk-held__asks" aria-live="polite">
                  {held.answered.map((a) => (
                    <li key={a.label} data-answer={a.approved ? 'yes' : 'no'}>
                      {a.approved ? `${a.label} approved, with a second seat for the rest. Take the payment.` : `${a.label} was declined. Open the booking to pick another seat for that passenger.`}
                    </li>
                  ))}
                </ul>
              ) : null}

              {holdOnly ? (
                <p className="dk-next">Held. Take the payment with its UPI reference in the payment card; the ticket is issued once it is checked.</p>
              ) : null}

              {waitingOnConductor || holdOnly ? null : (
                <section className="dk-paystep" aria-labelledby={`${uid}-pay-title`}>
                  <h3 className="dk-paystep__title" id={`${uid}-pay-title`}>
                    Take {formatRupees(held.totalPaise)}
                  </h3>
                  <PayButton bookingId={held.bookingId} code={held.code} />

                  <fieldset className="dk-method" aria-describedby={errors.utr ? `${uid}-utr-error` : undefined}>
                    {/* with one way to pay, the field's own label says it all */}
                    <legend className={canTakeCash ? 'st-field__label' : 'sr-only'}>Record the payment</legend>
                    {canTakeCash ? (
                      <div className="st-seg dk-method__seg">
                        <label className="st-seg__opt">
                          <input className="st-seg__input" type="radio" name={`${uid}-method`} value="upi" checked={method === 'upi'} disabled={busy} onChange={() => setMethod('upi')} />
                          <span className="st-seg__label">UPI paid</span>
                        </label>
                        <label className="st-seg__opt">
                          <input className="st-seg__input" type="radio" name={`${uid}-method`} value="cash" checked={method === 'cash'} disabled={busy} onChange={() => setMethod('cash')} />
                          <span className="st-seg__label">Cash received</span>
                        </label>
                      </div>
                    ) : null}
                    {method === 'upi' || !canTakeCash ? (
                      <Field id={`${uid}-utr`} label="UPI reference" hint="The 12-digit number on the passenger’s payment screen." error={errors.utr ?? utrProblem ?? undefined}>
                        {(control) => (
                          <input
                            {...control}
                            className="st-input st-input--mono"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={20}
                            value={utr}
                            disabled={busy}
                            onChange={(e) => {
                              setUtr(e.target.value);
                              if (errors.utr) setErrors(({ utr: _gone, ...rest }) => rest);
                            }}
                          />
                        )}
                      </Field>
                    ) : null}
                    {method === 'cash' ? (
                      <p className="dk-method__cash" role="status">
                        {formatRupees(held.totalPaise)} in cash, in your hand. Confirm the booking to issue the ticket.
                      </p>
                    ) : null}
                    {canTakeCash && method === '' ? <p className="dk-method__hint">Choose how the passenger paid.</p> : null}
                  </fieldset>
                </section>
              )}

              <div className="dk-held__more">
                <Button variant="ghost" size="sm" onClick={letGo} disabled={busy}>
                  Let the hold go
                </Button>
                <Button variant="ghost" size="sm" href={bookingHref(held.bookingId)}>
                  Open booking
                </Button>
              </div>
            </div>
          ) : null}

          {phase === 'done' && done ? <TicketShown ticket={done} partWords={partWords} bookingHref={bookingHref} /> : null}
        </div>

        {hasWork ? (
          <div className="dk-panel__foot">
            <p className="dk-total">
              <span className="dk-total__label">
                {summary}
                {surcharge.percent && phase === 'form' ? `, ${surcharge.name ?? 'surcharge'} +${surcharge.percent}%` : ''}
              </span>
              <span className="dk-total__value">{formatRupees(shownTotal)}</span>
            </p>
            {phase === 'form' ? (
              <Button type="submit" variant="primary" loading={busy} disabled={!windowOpen}>
                Hold seats
              </Button>
            ) : phase === 'held' && holdOnly ? null : phase === 'held' ? (
              <Button type="submit" variant="primary" loading={busy} disabled={!recorded} aria-describedby={recorded ? undefined : `${uid}-why-off`}>
                Confirm booking
              </Button>
            ) : (
              <Button variant="primary" onClick={reset}>
                Sell more seats
              </Button>
            )}
            {phase === 'held' && !holdOnly && !recorded ? (
              <p className="dk-panel__why" id={`${uid}-why-off`}>
                {waitingOnConductor ? 'Waiting for the conductor to decide.' : 'Record the payment to confirm.'}
              </p>
            ) : null}
          </div>
        ) : null}
      </form>
    </aside>
  );
}
