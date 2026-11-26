import { TicketIcon } from '@/components/icons';
import { commissionRule } from '@/lib/domain/commission';
import { bpsWords, formatPaise } from '@/lib/domain/upi';
import { formatIstDate } from '@/lib/format';
import type { CommissionBreakdown, CommissionLine, CommissionSummary } from '@/lib/server/commission';
import Badge from '../Badge';
import EmptyState from '../EmptyState';
import MonthBars from './MonthBars';
import '@/styles/staff/commission.css';

/* One agent's commission, the same on the agent's own page and the admin's Commission card: the four
   totals and the sum that ties them, the rule in one line, the months, then every booking with its
   fare, rate and commission, and whether it was earned, paid (which payout) or reversed (which
   cancellation). Amounts are the ledger's; the formula is shown beside them. */

const CANCEL_WORDS: Record<string, string> = { requested: 'asked', approved: 'approved', declined: 'declined', refunded: 'refunded' };

function State({ line, own }: { line: CommissionLine; own: boolean }) {
  const r = line.reversal;
  if (line.state === 'reversed' && r) {
    const c = r.cancellation;
    return (
      <>
        <Badge tone="danger">Reversed</Badge>
        <span className="cm-note">
          {c ? `Cancellation ${CANCEL_WORDS[c.status] ?? c.status}, ${formatIstDate(c.requestedAt)}.` : `Cancelled ${formatIstDate(r.at)}.`} {formatPaise(r.amountPaise)}
          {line.earnedPayout
            ? r.payout
              ? `, taken off payout #${r.payout.id} (${formatIstDate(r.payout.at)}).`
              : `. It was paid in payout #${line.earnedPayout.id}, so it comes off the next payout.`
            : '.'}
        </span>
      </>
    );
  }
  if (line.state === 'paid' && line.earnedPayout) {
    return (
      <>
        <Badge tone="success">Paid</Badge>
        <span className="cm-note">
          Payout #{line.earnedPayout.id}, {formatIstDate(line.earnedPayout.at)}
        </span>
      </>
    );
  }
  return (
    <>
      <Badge tone="info">Earned</Badge>
      <span className="cm-note">{own ? 'In your next payout' : 'Waiting for the next payout'}</span>
    </>
  );
}

export default function CommissionView({
  summary,
  breakdown,
  bps,
  own = true,
}: {
  summary: CommissionSummary;
  breakdown: CommissionBreakdown;
  bps: number;
  own?: boolean;
}) {
  const t = breakdown.totals;
  const rate = bpsWords(bps);
  return (
    <>
      <dl className="py-figs cm-figs">
        <div className="py-fig" data-main>
          <dt>Waiting to be paid</dt>
          <dd>{formatPaise(t.waitingPaise)}</dd>
        </div>
        <div className="py-fig">
          <dt>Earned</dt>
          <dd>{formatPaise(t.earnedPaise)}</dd>
        </div>
        <div className="py-fig">
          <dt>Reversed</dt>
          <dd>{formatPaise(t.reversedPaise)}</dd>
        </div>
        <div className="py-fig">
          <dt>{own ? 'Paid to you' : 'Paid out'}</dt>
          <dd>{formatPaise(t.paidPaise)}</dd>
        </div>
      </dl>

      <div className="cm-how">
        <p className="cm-how__rule">
          {own ? commissionRule(rate) : `This agent earns ${rate} of each ticket they refer, once the ticket is confirmed. A cancelled ticket takes it back.`}
        </p>
        <p className="cm-how__sum">
          <span>Commission on a ticket = its fare total × the rate when it was confirmed, rounded down to the paisa.</span>{' '}
          <span>
            Earned {formatPaise(t.earnedPaise)} − reversed {formatPaise(Math.abs(t.reversedPaise))} − paid out {formatPaise(t.paidPaise)} = waiting{' '}
            {formatPaise(t.earnedPaise + t.reversedPaise - t.paidPaise)}
            {t.balanced ? '.' : `. The ledger shows ${formatPaise(t.waitingPaise)} waiting, and that is what the next payout pays.`}
          </span>
        </p>
      </div>

      {breakdown.lines.length === 0 ? (
        <EmptyState icon={TicketIcon} title="No commission yet">
          {own ? 'When a ticket you referred is confirmed, it shows here with your commission on it.' : 'When a ticket this agent referred is confirmed, it shows here with the commission on it.'}
        </EmptyState>
      ) : (
        <>
          <section className="st-panel" aria-labelledby="cm-lines-title">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="cm-lines-title">
                Booking by booking
              </h2>
              <p className="st-panel__meta">{breakdown.lines.length === 1 ? '1 booking' : `${breakdown.lines.length} bookings`}</p>
            </div>
            <table className="cm-table">
              <thead>
                <tr>
                  <th scope="col">Booking</th>
                  <th scope="col" className="cm-r">
                    Fare total
                  </th>
                  <th scope="col" className="cm-r">
                    Rate
                  </th>
                  <th scope="col" className="cm-r">
                    Commission
                  </th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {breakdown.lines.map((l) => (
                  <tr key={l.bookingId} data-state={l.state}>
                    <th scope="row" className="cm-booking">
                      <span className="cm-code">{l.code}</span>
                      <span className="cm-trip">
                        {l.trip.fromCity} to {l.trip.toCity}, {formatIstDate(l.trip.departAt)}
                      </span>
                    </th>
                    <td className="cm-r cm-num" data-label="Fare total">
                      {formatPaise(l.totalPaise)}
                    </td>
                    <td className="cm-r cm-num" data-label="Rate">
                      {bpsWords(l.bps)}
                    </td>
                    <td className="cm-r cm-amt" data-label="Commission">
                      <span className="cm-num cm-amt__value" data-struck={l.state === 'reversed' || undefined}>
                        {formatPaise(l.earnedPaise)}
                      </span>
                      {l.matches ? null : (
                        <span className="cm-note">
                          The formula gives {formatPaise(l.formulaPaise)}; the recorded {formatPaise(l.earnedPaise)} counts.
                        </span>
                      )}
                    </td>
                    <td className="cm-state" data-label="Status">
                      <State line={l} own={own} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="st-panel" aria-labelledby="py-months">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="py-months">
                By month
              </h2>
            </div>
            <MonthBars months={summary.months} />
          </section>
        </>
      )}
    </>
  );
}
