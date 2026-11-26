'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { formatRupees } from '@/lib/format';
import { requestCancellationAction } from '@/lib/server/cancellation-actions';
import type { CancellationRow } from '@/lib/server/cancellations';
import Button from '../Button';
import { Field } from '../Field';
import { toast } from '../Toast';
import { CancellationCard } from './CancellationsTab';

/* The booking page's Cancellation panel. With no request yet: what cancelling now gives back by the
   tiers, an optional reason, and "Ask to cancel" (staff asking for the customer; after boarding it is a
   no-show at 0 %). With one: the queue's own card, to decide or record the refund right here. */

export type StaffPreview = { percent: number; refundPaise: number; hoursBefore: number; totalPaise: number; allowed: boolean; why: string | null };

export default function CancelSheet({
  bookingId,
  base,
  preview,
  row,
  canRefund,
  now,
}: {
  bookingId: number;
  base: '/admin' | '/team' | '/conductor';
  preview: StaffPreview | null;
  row: CancellationRow | null;
  canRefund: boolean;
  now: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  const showForm = preview?.allowed && (!row || row.status === 'declined');
  if (!row && !preview?.allowed) return null;

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await requestCancellationAction(bookingId, reason);
      if (r.ok) {
        toast('Cancellation asked. Decide on it below or in Cancellations.');
        setOpen(false);
        startTransition(() => router.refresh());
      } else setError(r.errors.form ?? Object.values(r.errors)[0] ?? 'Not asked. Try again.');
    } catch {
      setError('Not asked: we could not reach Bus Radio. Check the connection and try again.');
    }
    setBusy(false);
  }

  return (
    <section className="st-panel cx-sheet" aria-labelledby="cx-sheet-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="cx-sheet-title">
          Cancellation
        </h2>
        {row && base !== '/conductor' ? (
          <a className="st-link st-panel__meta" href={`${base}/cancellations`}>
            All cancellations
          </a>
        ) : null}
      </div>
      <div className="st-panel__body cx-sheet__body">
        {row && row.status !== 'declined' ? <CancellationCard row={row} base={base} canRefund={canRefund} now={now} headingLevel={3} /> : null}
        {row?.status === 'declined' ? <p className="cx-card__note">Declined before{row.decisionNote ? `: ${row.decisionNote}` : '.'} You may ask again.</p> : null}
        {showForm && preview ? (
          open ? (
            <form className="cx-card__form" onSubmit={ask}>
              <p className="cx-card__q">
                {preview.percent > 0
                  ? `By the tiers, ${formatRupees(preview.refundPaise)} goes back (${preview.percent} % of ${formatRupees(preview.totalPaise)}), ${preview.hoursBefore} h before boarding.`
                  : preview.hoursBefore < 0
                    ? 'Boarding time has passed: this is a no-show, nothing goes back by the tiers. You can change the amount when approving.'
                    : 'By the tiers, nothing goes back.'}
              </p>
              <Field id="cx-reason" label="Reason" optional hint="What the customer said, for the record.">
                {(c) => <input {...c} className="st-input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
              </Field>
              {error ? (
                <p className="st-field__error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="cx-card__acts">
                <Button type="submit" variant="danger" loading={busy}>
                  Ask to cancel
                </Button>
                <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                  Back
                </Button>
              </div>
            </form>
          ) : (
            <div className="cx-sheet__start">
              <p className="cx-card__note">
                Cancelling now gives {formatRupees(preview.refundPaise)} back ({preview.percent} %).
              </p>
              <Button variant="secondary" onClick={() => setOpen(true)}>
                Cancel for the customer
              </Button>
            </div>
          )
        ) : null}
      </div>
    </section>
  );
}
