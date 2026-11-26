'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CANCEL_REASONS } from '@/lib/domain/refunds';
import { formatRupees } from '@/lib/format';
import { requestCancellationAction } from '@/lib/server/cancellation-actions';
import '@/styles/booking/cancel.css';

/**
 * "Cancel this ticket", asked again in place (never a pop-up): the refund in words before anything
 * happens, an optional reason as chips, then Confirm. Done on the server and the page refreshed; the
 * result is announced and focus lands on it.
 */
export default function CancelBooking({
  bookingId,
  code,
  refundPaise,
  percent,
  because,
  compact = false,
}: {
  bookingId: number;
  code: string;
  refundPaise: number;
  percent: number;
  /** "you cancel 48 hours or more before boarding" */
  because: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const askRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const wasAsking = useRef(false);

  useEffect(() => {
    if (asking) askRef.current?.focus();
    else if (wasAsking.current && !done) openRef.current?.focus();
    wasAsking.current = asking;
  }, [asking, done]);

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  async function confirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const r = await requestCancellationAction(bookingId, reason);
      if (r.ok) {
        setPending(false);
        setAsking(false);
        setDone(true);
        router.refresh();
        return;
      }
      setError(r.errors.form ?? 'Not asked. Try again in a minute.');
    } catch {
      setError('Not asked: we could not reach Bus Radio. Check your connection and try again.');
    }
    setPending(false);
  }

  const money = refundPaise > 0 ? `You get ${formatRupees(refundPaise)} back (${percent} %), because ${because}.` : `Nothing comes back, because ${because}.`;
  const qId = `bk-cb-q-${bookingId}`;

  return (
    <div className={`bk-cb${compact ? ' bk-cb--compact' : ''}`}>
      <p className="bk-visually-hidden" role="status" aria-live="polite">
        {done ? 'Cancellation asked.' : ''}
      </p>
      {done ? (
        <p className="bk-cb__done" ref={doneRef} tabIndex={-1}>
          Cancellation asked for {code}. Our team checks it and pays {refundPaise > 0 ? formatRupees(refundPaise) : 'any refund'} back to you by UPI.
        </p>
      ) : asking ? (
        <div className="bk-cb__ask" ref={askRef} tabIndex={-1} role="group" aria-labelledby={qId}>
          <p className="bk-cb__q" id={qId}>
            Cancel ticket {code}?
          </p>
          <p className="bk-cb__money">{money}</p>
          <fieldset className="bk-cb__reasons">
            <legend>Why? (optional)</legend>
            <div className="bk-cb__chips">
              {CANCEL_REASONS.map((r) => (
                <button key={r} type="button" className="bk-cb__chip" aria-pressed={reason === r} onClick={() => setReason(reason === r ? null : r)}>
                  {r}
                </button>
              ))}
            </div>
          </fieldset>
          <p className="bk-cb__x">The seats go back on sale once our team approves it. This can’t be undone.</p>
          <div className="bk-cb__acts">
            <button type="button" className="bk-btn bk-btn--danger" onClick={confirm} aria-disabled={pending || undefined}>
              {pending ? 'Asking…' : 'Yes, cancel it'}
            </button>
            <button type="button" className="bk-btn bk-btn--line" onClick={() => setAsking(false)} disabled={pending}>
              Keep my ticket
            </button>
          </div>
        </div>
      ) : (
        <div className="bk-cb__start">
          {compact ? null : <p className="bk-cb__hint">{refundPaise > 0 ? `Cancel now and get ${formatRupees(refundPaise)} back (${percent} %).` : 'Cancelling now gives nothing back.'}</p>}
          <button type="button" className="bk-btn bk-btn--line" ref={openRef} onClick={() => setAsking(true)}>
            Cancel this ticket
          </button>
        </div>
      )}
      {error ? (
        <p className="bk-cb__msg" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
