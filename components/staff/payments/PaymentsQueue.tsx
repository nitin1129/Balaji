'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertIcon, CheckIcon, InfoIcon, PhoneIcon } from '@/components/icons';
import { cleanUtr } from '@/lib/domain/booking';
import { REJECT_REASONS, formatPaise } from '@/lib/domain/upi';
import { formatIstDateTime, formatIstTime, formatPhone } from '@/lib/format';
import { confirmPaymentAction, rejectPaymentAction } from '@/lib/server/payment-actions';
import type { ProofRow } from '@/lib/server/payments';
import Button from '../Button';
import EmptyState from '../EmptyState';
import { Field } from '../Field';
import { toast } from '../Toast';

/* Payments to check, oldest first. Each card puts the screenshot beside what to compare it with: the
   amount, the UPI ID it should have gone to and the booking code in the note. The checker types the
   12-digit UTR (grouped as typed, numeric keypad) and confirms, which issues the ticket; or sends it
   back with a reason the customer will read. A screenshot seen before is flagged and needs a tick;
   a hold that ran out and lost a seat says which. */

const OFFLINE = 'Not done. Check the connection and try again.';

/** "412345678901" -> "4123 4567 8901" while typing; only digits count. */
const groupUtr = (raw: string) =>
  raw
    .replace(/\D/g, '')
    .slice(0, 12)
    .replace(/(\d{4})(?=\d)/g, '$1 ');

function ProofCard({ p, base, now }: { p: ProofRow; base: string; now: Date }) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [utr, setUtr] = useState('');
  const [dupOk, setDupOk] = useState(false);
  const [mode, setMode] = useState<'confirm' | 'reject'>('confirm');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const id = `py-${p.id}`;

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    const u = cleanUtr(utr);
    if (!u.ok || !u.utr) return setErrors({ utr: u.ok ? 'Type the 12-digit UPI reference from the screenshot.' : u.error });
    if (p.duplicateOf && !dupOk) return setErrors({ duplicate: `Compare it with ${p.duplicateOf.bookingCode}, then tick that it is a different payment.` });
    setBusy(true);
    setErrors({});
    try {
      const r = await confirmPaymentAction(p.id, { utr: u.utr, duplicateChecked: dupOk });
      if (!r.ok) setErrors(r.errors);
      else {
        toast(`Payment confirmed. Ticket issued: ${r.code}`);
        startRefresh(() => router.refresh());
      }
    } catch {
      setErrors({ form: OFFLINE });
    }
    setBusy(false);
  }

  async function reject(event: React.FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 3) return setErrors({ reason: 'Pick or type why, so the customer knows what to send.' });
    setBusy(true);
    setErrors({});
    try {
      const r = await rejectPaymentAction(p.id, reason.trim());
      if (!r.ok) setErrors(r.errors);
      else {
        toast(`Sent back to the customer: ${reason.trim()}`, 'info');
        startRefresh(() => router.refresh());
      }
    } catch {
      setErrors({ form: OFFLINE });
    }
    setBusy(false);
  }

  const flagged = Boolean(p.duplicateOf) || p.seatsLost.length > 0;

  return (
    <li className="py-proof" data-flag={flagged || undefined} aria-labelledby={`${id}-code`}>
      <div className="py-proof__layout">
        <a className="py-shot" href={p.imageUrl} target="_blank" rel="noopener" aria-label={`Screenshot for ${p.bookingCode}, opens full size`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, access-checked file: never through the image optimiser */}
          <img src={p.imageUrl} alt={`Payment screenshot for ${p.bookingCode}`} loading="lazy" decoding="async" />
        </a>
        <div>
          <div className="py-proof__head">
            <p className="py-proof__code" id={`${id}-code`}>
              <a href={`${base}/bookings/${p.bookingId}`}>{p.bookingCode}</a>
            </p>
            <p className="py-muted">Sent {formatIstDateTime(new Date(p.uploadedAt), now)}</p>
          </div>
          <p className="py-muted">{p.tripLine}</p>
          <dl className="py-proof__expect">
            <div>
              <dt>Amount</dt>
              <dd className="py-proof__amount">{formatPaise(p.amountPaise)}</dd>
            </div>
            <div>
              <dt>Paid to</dt>
              <dd className="py-mono">{p.upi ? p.upi.vpa : 'No pay link was sent'}</dd>
            </div>
            <div>
              <dt>Note on the payment</dt>
              <dd className="py-mono">{p.bookingCode}</dd>
            </div>
            <div>
              <dt>Customer</dt>
              <dd>
                {p.customer.name},{' '}
                <a className="dk-tel" href={`tel:${p.customer.phone}`}>
                  <PhoneIcon />
                  <span>{formatPhone(p.customer.phone)}</span>
                </a>
              </dd>
            </div>
            <div>
              <dt>Seats kept</dt>
              <dd>{p.holdEndsAt && !p.ranOut ? `until ${formatIstTime(new Date(p.holdEndsAt))}` : 'The hold ran out'}</dd>
            </div>
          </dl>
        </div>
      </div>

      {flagged ? (
        <div className="py-flags">
          {p.duplicateOf ? (
            <p className="st-callout st-callout--warning" role="note">
              <AlertIcon />
              <span>Same screenshot as {p.duplicateOf.bookingCode}. Check the UTR and the time on both before confirming.</span>
            </p>
          ) : null}
          {p.seatsLost.length ? (
            <p className="st-callout st-callout--danger" role="note">
              <AlertIcon />
              <span>Seats lost: {p.seatsLost.join(', ')} went to someone else after the hold ran out. Confirming will be refused; send it back or hold new seats.</span>
            </p>
          ) : p.ranOut ? (
            <p className="st-callout st-callout--info" role="note">
              <InfoIcon />
              <span>The hold ran out, but its seats are still free: confirming books them.</span>
            </p>
          ) : null}
        </div>
      ) : null}

      {mode === 'confirm' ? (
        <form className="py-checkform" onSubmit={confirm} noValidate>
          <Field id={`${id}-utr`} label="UPI reference (UTR)" hint="The 12-digit number on the screenshot. Used once only." error={errors.utr}>
            {(c) => (
              <input
                {...c}
                className="st-input st-input--mono"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={14}
                placeholder="0000 0000 0000"
                value={utr}
                disabled={busy}
                onChange={(e) => setUtr(groupUtr(e.target.value))}
              />
            )}
          </Field>
          {p.duplicateOf ? (
            <label className="py-check">
              <input type="checkbox" checked={dupOk} disabled={busy} onChange={(e) => setDupOk(e.target.checked)} />
              <span>I compared it with {p.duplicateOf.bookingCode} and it is a different payment.</span>
            </label>
          ) : null}
          {errors.duplicate || errors.seats || errors.form ? (
            <p className="st-field__error" role="alert">
              <AlertIcon />
              {errors.duplicate ?? errors.seats ?? errors.form}
            </p>
          ) : null}
          <div className="py-checkform__acts">
            <Button type="submit" variant="primary" icon={CheckIcon} loading={busy}>
              Confirm and issue ticket
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => (setMode('reject'), setErrors({}))}>
              Send back
            </Button>
          </div>
        </form>
      ) : (
        <form className="py-checkform" onSubmit={reject}>
          <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
            <legend className="st-field__label">Why it is being sent back</legend>
            <div className="py-reasons" style={{ marginTop: 'var(--st-2)' }}>
              {REJECT_REASONS.map((r) => (
                <button key={r} type="button" className="py-chip" aria-pressed={reason === r} onClick={() => setReason(r)}>
                  {r}
                </button>
              ))}
            </div>
          </fieldset>
          <Field id={`${id}-reason`} label="Or in your words" hint="The customer reads this in the chat." error={errors.reason}>
            {(c) => <input {...c} className="st-input" maxLength={300} autoComplete="off" value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {errors.form ? (
            <p className="st-field__error" role="alert">
              <AlertIcon />
              {errors.form}
            </p>
          ) : null}
          <div className="py-checkform__acts">
            <Button type="submit" variant="danger" loading={busy}>
              Send back to the customer
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => (setMode('confirm'), setErrors({}))}>
              Back to confirming
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

export default function PaymentsQueue({ proofs, base, now }: { proofs: ProofRow[]; base: string; now: string }) {
  const at = new Date(now);
  if (proofs.length === 0) {
    return (
      <section className="st-panel" aria-label="Payments to check">
        <EmptyState icon={CheckIcon} title="No payments to check">
          When a customer sends a payment screenshot, in the chat or on their pay page, it waits here with the amount and the UPI ID to compare.
        </EmptyState>
      </section>
    );
  }
  return (
    <ul className="py-queue">
      {proofs.map((p) => (
        <ProofCard key={p.id} p={p} base={base} now={at} />
      ))}
    </ul>
  );
}
