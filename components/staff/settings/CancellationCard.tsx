'use client';

import { REFUND_TIER_LIMITS } from '@/lib/domain/settings';
import { refundFor, tierLines, type RefundTier } from '@/lib/domain/refunds';
import { formatRupees } from '@/lib/format';
import type { Settings } from '@/lib/server/settings';
import Button from '../Button';
import SettingsCard from './SettingsCard';
import '@/styles/staff/cancellations.css';

/* The refund tiers: rows of "cancelled at least N hours before boarding gives P % back", hours
   falling, the last at 0 h; after boarding nothing comes back. The preview reads them in words with
   an example on a ₹1,000 ticket. The rows are held as text while typed; the server checks them. */

type Row = { minHours: string; percent: string };

const toRows = (tiers: RefundTier[]): Row[] => tiers.map((t) => ({ minHours: String(t.minHours), percent: String(t.percent) }));
const pack = (rows: Row[]) => JSON.stringify(rows);
const unpack = (s: string): Row[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const asNumber = (s: string) => (/^\d{1,3}$/.test(s.trim()) ? Number(s.trim()) : s);

export default function CancellationCard({ settings }: { settings: Settings }) {
  const initial = { cancellationTiers: pack(toRows(settings.cancellationTiers)) };
  return (
    <SettingsCard
      id="set-cancellation"
      group="cancellation"
      title="Cancellation refunds"
      description="How much comes back when a ticket is cancelled, by how long before the passenger’s boarding it is asked. Fixed when the customer asks."
      initial={initial}
      fromSettings={(s) => ({ cancellationTiers: pack(toRows(s.cancellationTiers)) })}
      toInput={(d) => ({ cancellationTiers: unpack(d.cancellationTiers as string).map((r) => ({ minHours: asNumber(r.minHours), percent: asNumber(r.percent) })) })}
      savedText={() => 'Saved. New cancellations use these refunds.'}
      preview={(d) => {
        const rows = unpack(d.cancellationTiers as string);
        const tiers = rows.every((r) => /^\d+$/.test(r.minHours) && /^\d+$/.test(r.percent))
          ? rows.map((r) => ({ minHours: Number(r.minHours), percent: Number(r.percent) }))
          : settings.cancellationTiers;
        const board = new Date(Date.UTC(2030, 0, 10, 12));
        const ex = refundFor(100000, board, new Date(board.getTime() - 30 * 3_600_000), tiers);
        return (
          <figure className="set-preview" aria-label="Preview: the refunds in words">
            <figcaption className="set-preview__label">What customers are told</figcaption>
            <div className="set-preview__body">
              <ul className="set-muted">
                {tierLines(tiers).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
              <p className="set-muted">
                A ₹1,000 ticket cancelled 30 hours before boarding gets {formatRupees(ex.refundPaise)} back ({ex.percent} %).
              </p>
            </div>
          </figure>
        );
      }}
    >
      {({ draft, set, errors, busy }) => {
        const rows = unpack(draft.cancellationTiers as string);
        const put = (next: Row[]) => set('cancellationTiers', pack(next));
        return (
          <fieldset className="set-tiers" aria-describedby={errors.cancellationTiers ? 'set-cancellation-cancellationTiers-error' : undefined}>
            <legend className="st-field__label">Refund tiers</legend>
            <ol className="set-tiers__list">
              {rows.map((r, i) => (
                <li key={i} className="set-tiers__row">
                  <label className="set-tiers__cell">
                    <span>{i === rows.length - 1 ? 'From (hours)' : 'At least (hours)'}</span>
                    <input
                      className="st-input"
                      id={i === 0 ? 'set-cancellation-cancellationTiers' : undefined}
                      inputMode="numeric"
                      maxLength={3}
                      value={r.minHours}
                      disabled={busy}
                      onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, minHours: e.target.value.replace(/\D/g, '') } : x)))}
                    />
                  </label>
                  <label className="set-tiers__cell">
                    <span>Refund (%)</span>
                    <input
                      className="st-input"
                      inputMode="numeric"
                      maxLength={3}
                      value={r.percent}
                      disabled={busy}
                      onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, percent: e.target.value.replace(/\D/g, '') } : x)))}
                    />
                  </label>
                  <Button variant="ghost" size="sm" disabled={busy || rows.length <= REFUND_TIER_LIMITS.min} onClick={() => put(rows.filter((_, j) => j !== i))}>
                    Remove
                  </Button>
                </li>
              ))}
            </ol>
            {errors.cancellationTiers ? (
              <p className="st-field__error" id="set-cancellation-cancellationTiers-error">
                {errors.cancellationTiers}
              </p>
            ) : null}
            <p className="st-field__hint">Hours fall row by row; the last row starts at 0. After boarding nothing comes back.</p>
            {rows.length < REFUND_TIER_LIMITS.max ? (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => put([...rows.slice(0, -1), { minHours: '', percent: '' }, ...rows.slice(-1)])}>
                Add a tier
              </Button>
            ) : null}
          </fieldset>
        );
      }}
    </SettingsCard>
  );
}
