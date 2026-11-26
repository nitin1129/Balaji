'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertIcon } from '@/components/icons';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstDate } from '@/lib/format';
import { payOutAction } from '@/lib/server/commission-actions';
import Button from '../Button';
import { Field } from '../Field';
import { toast } from '../Toast';

/* Pay an agent: the net of every unpaid entry, the entries it covers, an optional UTR and note. One
   payment record; reversals carry into the next one when the net is not above ₹0. */

export type UnpaidEntry = { id: number; at: string; code: string; kind: 'earned' | 'reversed'; amountPaise: number };

export default function PayoutForm({ agentId, name, entries }: { agentId: number; name: string; entries: UnpaidEntry[] }) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [open, setOpen] = useState(false);
  const [utr, setUtr] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const net = entries.reduce((s, e) => s + e.amountPaise, 0);

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await payOutAction(agentId, { utr, note });
      if (!r.ok) setErrors(r.errors);
      else {
        toast(`Paid ${formatPaise(r.amountPaise)} to ${name}`);
        setOpen(false);
        startRefresh(() => router.refresh());
      }
    } catch {
      setErrors({ form: 'Not paid. Check the connection and try again.' });
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <Button size="sm" variant={net > 0 ? 'primary' : 'secondary'} disabled={net <= 0} onClick={() => setOpen(true)}>
        {net > 0 ? `Pay out ${formatPaise(net)}` : 'Nothing to pay'}
      </Button>
    );
  }

  return (
    <form className="py-payout" onSubmit={pay} aria-label={`Pay ${name}`}>
      <p style={{ margin: 0 }}>
        Paying <strong className="py-num">{formatPaise(net)}</strong> to {name} for {entries.length} {entries.length === 1 ? 'entry' : 'entries'}:
      </p>
      <div className="st-table-wrap">
        <table className="st-table py-ledger">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Booking</th>
              <th scope="col">What</th>
              <th scope="col" style={{ textAlign: 'end' }}>
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{formatIstDate(new Date(e.at))}</td>
                <td className="py-mono">{e.code}</td>
                <td>{e.kind === 'earned' ? 'Earned' : 'Cancelled, taken back'}</td>
                <td className="py-num" style={{ textAlign: 'end' }} data-neg={e.amountPaise < 0 || undefined}>
                  {formatPaise(e.amountPaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="py-payout__grid">
        <Field id={`po-utr-${agentId}`} label="UPI reference" optional hint="12 digits, if you paid by UPI." error={errors.utr}>
          {(c) => <input {...c} className="st-input st-input--mono" inputMode="numeric" autoComplete="off" maxLength={20} value={utr} onChange={(e) => setUtr(e.target.value)} />}
        </Field>
        <Field id={`po-note-${agentId}`} label="Note" optional error={errors.note}>
          {(c) => <input {...c} className="st-input" maxLength={300} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
      {errors.form ? (
        <p className="st-field__error" role="alert">
          <AlertIcon />
          {errors.form}
        </p>
      ) : null}
      <div className="py-checkform__acts">
        <Button type="submit" variant="primary" loading={busy}>
          Record payment of {formatPaise(net)}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
