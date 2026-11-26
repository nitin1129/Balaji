import { TicketIcon } from '@/components/icons';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstDate } from '@/lib/format';
import type { CommissionSummary } from '@/lib/server/commission';
import Badge from '../Badge';
import EmptyState from '../EmptyState';
import MonthBars from './MonthBars';

/* One agent's commission: what is waiting to be paid, what was earned (net of cancellations), what
   was paid; the months; and every entry with its booking code. The agent's own page and the admin's
   Commission card show the same. */

export default function CommissionView({ summary, rateWords, own = true }: { summary: CommissionSummary; rateWords?: string; own?: boolean }) {
  return (
    <>
      <dl className="py-figs">
        <div className="py-fig" data-main>
          <dt>Waiting to be paid</dt>
          <dd>{formatPaise(summary.pendingPaise)}</dd>
        </div>
        <div className="py-fig">
          <dt>Earned</dt>
          <dd>{formatPaise(summary.earnedPaise)}</dd>
        </div>
        <div className="py-fig">
          <dt>{own ? 'Paid to you' : 'Paid'}</dt>
          <dd>{formatPaise(summary.paidPaise)}</dd>
        </div>
      </dl>
      {rateWords ? <p className="py-muted">{rateWords}</p> : null}

      {summary.entries.length === 0 ? (
        <EmptyState icon={TicketIcon} title="No commission yet">
          {own ? 'When a customer you sent pays for their ticket, your commission shows here.' : 'When a customer this agent sent pays for their ticket, the commission shows here.'}
        </EmptyState>
      ) : (
        <>
          <section className="st-panel" aria-labelledby="py-months">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="py-months">
                By month
              </h2>
            </div>
            <MonthBars months={summary.months} />
          </section>
          <section className="st-panel" aria-labelledby="py-entries">
            <div className="st-panel__head">
              <h2 className="st-panel__title" id="py-entries">
                Bookings
              </h2>
            </div>
            <div className="st-table-wrap">
              <table className="st-table py-ledger">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Booking</th>
                    <th scope="col" style={{ textAlign: 'end' }}>
                      Amount
                    </th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.entries.map((e, i) => (
                    <tr key={`${e.bookingCode}-${e.kind}-${i}`}>
                      <td className="py-ledger__date" data-label="Date">
                        {formatIstDate(new Date(e.at))}
                      </td>
                      <td className="py-mono py-ledger__code" data-label="Booking">
                        {e.bookingCode}
                        {e.kind === 'reversed' ? <span className="py-muted"> cancelled</span> : null}
                      </td>
                      <td className="py-num py-ledger__amt" style={{ textAlign: 'end' }} data-label="Amount" data-neg={e.amountPaise < 0 || undefined}>
                        {formatPaise(e.amountPaise)}
                      </td>
                      <td className="py-ledger__state" data-label="Status">
                        {e.paid ? <Badge tone="success">Paid</Badge> : <Badge tone="info">Waiting</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
