'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CheckIcon, PhoneIcon } from '@/components/icons';
import { cleanUtr } from '@/lib/domain/booking';
import { formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import { approveCancellationAction, declineCancellationAction, recordRefundAction, type CancelResult } from '@/lib/server/cancellation-actions';
import type { CancellationRow } from '@/lib/server/cancellations';
import Badge, { type BadgeTone } from '../Badge';
import Button from '../Button';
import { Field } from '../Field';
import { toast } from '../Toast';

/* The Cancellations queue: asked (decide: approve, with another amount and a note if need be, or
   decline with a reason), then "Refund to pay" (the customer's phone and the amount; record it once
   paid by UPI), then done. Each card's answers open in place, never in a pop-up. */

const asDate = (d: Date | string | null) => (d === null ? null : d instanceof Date ? d : new Date(d));

const STATUS: Record<CancellationRow['status'], { label: string; tone: BadgeTone }> = {
  requested: { label: 'To decide', tone: 'warning' },
  approved: { label: 'Refund to pay', tone: 'info' },
  refunded: { label: 'Refunded', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
};

/** "Boards in 2 days 4 h", "Boards in 40 min", "Boarded 3 h ago". */
function boardsIn(boardAt: Date, now: number): string {
  const ms = boardAt.getTime() - now;
  const m = Math.round(Math.abs(ms) / 60_000);
  const span = m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${Math.floor(m / 1440)} days ${Math.floor((m % 1440) / 60)} h`;
  return ms >= 0 ? `Boards in ${span}` : `Boarded ${span} ago`;
}

export function CancellationCard({
  row,
  base,
  canRefund,
  now,
  headingLevel = 2,
}: {
  row: CancellationRow;
  base: '/admin' | '/team' | '/conductor';
  /** Admin and the team record refunds; the conductor only decides. */
  canRefund: boolean;
  now: number;
  headingLevel?: 2 | 3;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'idle' | 'approve' | 'decline'>('idle');
  const [amount, setAmount] = useState(String(Math.round(row.refundPaise / 100)));
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [utr, setUtr] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const H = headingLevel === 2 ? 'h2' : 'h3';
  const boardAt = asDate(row.boardAt)!;
  const changed = Number(amount.replace(/[₹,\s]/g, '')) * 100 !== row.quotedPaise;
  const st = STATUS[row.status];

  async function act(name: string, fn: () => Promise<CancelResult>, done: string) {
    if (busy) return;
    setBusy(name);
    setErrors({});
    try {
      const r = await fn();
      if (r.ok) {
        toast(done);
        setMode('idle');
        startTransition(() => router.refresh());
      } else {
        setErrors(r.errors);
        if (r.errors.form) toast(r.errors.form, 'error');
      }
    } catch {
      toast('Not saved: we could not reach Bus Radio. Check the connection and try again.', 'error');
    }
    setBusy(null);
  }

  const approve = (e: React.FormEvent) => {
    e.preventDefault();
    void act('approve', () => approveCancellationAction(row.id, { refundRupees: amount, note }), `${row.code} cancelled. Its seats are free again.`);
  };
  const decline = (e: React.FormEvent) => {
    e.preventDefault();
    void act('decline', () => declineCancellationAction(row.id, reason), `Declined. ${row.code} stays an issued ticket.`);
  };
  const refund = (e: React.FormEvent) => {
    e.preventDefault();
    const u = cleanUtr(utr);
    if (!u.ok) {
      setErrors({ utr: u.error });
      return;
    }
    void act('refund', () => recordRefundAction(row.id, { utr }), `Refund for ${row.code} recorded.`);
  };

  return (
    <article className="cx-card" data-status={row.status} aria-labelledby={`cx-${row.id}`}>
      <header className="cx-card__head">
        <H className="cx-card__code" id={`cx-${row.id}`}>
          <a href={`${base}/bookings/${row.bookingId}`}>{row.code}</a>
          <span className="sr-only">, </span>
        </H>
        <Badge tone={st.tone}>{st.label}</Badge>
      </header>

      <div className="cx-card__trip">
        <p className="cx-card__route">
          {row.boardCity} to {row.dropCity}
        </p>
        <p className="cx-card__when">
          {formatIstDate(boardAt)}, {formatIstTime(boardAt)} on {row.busCode}
          {row.status === 'requested' ? <span className="cx-card__left">{boardsIn(boardAt, now)}</span> : null}
        </p>
        {row.passenger ? <p className="cx-card__who">{row.passenger}</p> : null}
      </div>

      <dl className="cx-card__money">
        <div>
          <dt>Refund</dt>
          <dd className="cx-card__refund">{formatRupees(row.refundPaise)}</dd>
        </div>
        <div>
          <dt>Paid</dt>
          <dd>{formatRupees(row.totalPaise)}</dd>
        </div>
        <div>
          <dt>Tier</dt>
          <dd>
            {row.percent} %, {row.hoursBefore >= 0 ? `${row.hoursBefore} h before` : 'after boarding'}
          </dd>
        </div>
      </dl>
      {row.refundPaise !== row.quotedPaise ? <p className="cx-card__note">Changed from the {formatRupees(row.quotedPaise)} quoted{row.decisionNote ? `: ${row.decisionNote}` : '.'}</p> : null}

      <p className="cx-card__asked">
        Asked by {row.requestedBy.name} ({ROLE_LABEL[row.requestedBy.role].toLowerCase()}), {formatIstDateTime(asDate(row.requestedAt)!)}
        {row.reason ? <span className="cx-card__reason">“{row.reason}”</span> : null}
      </p>

      {row.status === 'requested' && mode === 'idle' ? (
        <div className="cx-card__acts">
          <Button variant="primary" onClick={() => setMode('approve')}>
            Approve
          </Button>
          <Button variant="secondary" onClick={() => setMode('decline')}>
            Decline
          </Button>
        </div>
      ) : null}

      {row.status === 'requested' && mode === 'approve' ? (
        <form className="cx-card__form" onSubmit={approve}>
          <p className="cx-card__q">Approve? The seats free at once and the ticket shows CANCELLED.</p>
          <Field id={`cx-amt-${row.id}`} label="Refund in rupees" error={errors.amount} hint={`Quoted ${formatRupees(row.quotedPaise)} by the tiers. Change it only with a note.`}>
            {(c) => <input {...c} className="st-input st-input--short" inputMode="numeric" autoComplete="off" maxLength={9} value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          {changed || errors.note ? (
            <Field id={`cx-note-${row.id}`} label="Why the amount changed" error={errors.note}>
              {(c) => <textarea {...c} className="st-input" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          ) : null}
          <div className="cx-card__acts">
            <Button type="submit" variant="primary" loading={busy === 'approve'} disabled={busy !== null}>
              Approve and free the seats
            </Button>
            <Button variant="ghost" onClick={() => setMode('idle')} disabled={busy !== null}>
              Back
            </Button>
          </div>
        </form>
      ) : null}

      {row.status === 'requested' && mode === 'decline' ? (
        <form className="cx-card__form" onSubmit={decline}>
          <Field id={`cx-why-${row.id}`} label="Why decline" error={errors.reason} hint="The customer reads this on their ticket.">
            {(c) => <textarea {...c} className="st-input" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <div className="cx-card__acts">
            <Button type="submit" variant="danger" loading={busy === 'decline'} disabled={busy !== null}>
              Decline
            </Button>
            <Button variant="ghost" onClick={() => setMode('idle')} disabled={busy !== null}>
              Back
            </Button>
          </div>
        </form>
      ) : null}

      {row.status === 'approved' ? (
        <div className="cx-card__pay">
          <p className="cx-card__q">
            Pay {formatRupees(row.refundPaise)} back by UPI to{' '}
            <a className="cx-card__phone" href={`tel:${row.phone}`}>
              <PhoneIcon />
              {formatPhone(row.phone)}
            </a>
          </p>
          {canRefund ? (
            <form className="cx-card__form cx-card__form--row" onSubmit={refund}>
              <Field id={`cx-utr-${row.id}`} label="UPI reference" optional error={errors.utr} hint="The 12-digit number from your UPI app.">
                {(c) => <input {...c} className="st-input st-input--mono" inputMode="numeric" autoComplete="off" maxLength={20} value={utr} onChange={(e) => setUtr(e.target.value)} />}
              </Field>
              <Button type="submit" variant="primary" icon={CheckIcon} loading={busy === 'refund'} disabled={busy !== null}>
                Refund paid
              </Button>
            </form>
          ) : (
            <p className="cx-card__note">The office pays it back and records it.</p>
          )}
        </div>
      ) : null}

      {row.status === 'refunded' || row.status === 'declined' ? (
        <p className="cx-card__done">
          {row.status === 'refunded'
            ? `${row.refundPaise ? `Refund paid` : 'Nothing to refund'}${row.refundedBy ? ` by ${row.refundedBy}` : ''}${row.refundedAt ? `, ${formatIstDateTime(asDate(row.refundedAt)!)}` : ''}${row.refundUtr ? `. UPI reference ${row.refundUtr}` : ''}.`
            : `Declined${row.decidedBy ? ` by ${row.decidedBy}` : ''}${row.decisionNote ? `: ${row.decisionNote}` : '.'}`}
        </p>
      ) : null}
    </article>
  );
}

const GROUPS: { status: CancellationRow['status'][]; title: string; empty: string }[] = [
  { status: ['requested'], title: 'To decide', empty: 'Nothing to decide. Requests from customers, agents and staff come here first.' },
  { status: ['approved'], title: 'Refund to pay', empty: 'No refund is waiting. Approved cancellations wait here until the refund is paid.' },
  { status: ['refunded', 'declined'], title: 'Done', empty: 'Finished cancellations show here, newest first.' },
];

export default function CancellationsTab({ rows, base, canRefund, now }: { rows: CancellationRow[]; base: '/admin' | '/team' | '/conductor'; canRefund: boolean; now: number }) {
  return (
    <div className="cx-board">
      {GROUPS.map((g) => {
        const list = rows.filter((r) => g.status.includes(r.status));
        const id = `cx-g-${g.status[0]}`;
        return (
          <section key={g.title} className="cx-group" aria-labelledby={id}>
            <h2 className="cx-group__title" id={id}>
              {g.title}
              <span className="cx-group__n">{list.length}</span>
            </h2>
            {list.length ? (
              <ul className="cx-group__list">
                {list.map((r) => (
                  <li key={r.id}>
                    <CancellationCard row={r} base={base} canRefund={canRefund} now={now} headingLevel={3} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="cx-group__empty">{g.empty}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
