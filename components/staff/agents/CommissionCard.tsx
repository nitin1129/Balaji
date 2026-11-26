import { commissionBreakdown, commissionSummary, rateFor, unpaidEntries } from '@/lib/server/commission';
import CommissionView from '../commission/CommissionView';
import PayoutForm from '../commission/PayoutForm';
import '@/styles/staff/payments.css';

/* The Commission card on an agent's admin page (/admin/agents/[id]): their ledger and Pay out.
   Mounted by one line on that page: <CommissionCard agentId={agent.id} name={agent.name} />. */

export default async function CommissionCard({ agentId, name }: { agentId: number; name: string }) {
  const [summary, breakdown, bps, unpaid] = await Promise.all([commissionSummary(agentId), commissionBreakdown(agentId), rateFor(agentId), unpaidEntries(agentId)]);
  return (
    <section className="py-page" aria-labelledby="py-agent-commission">
      <div className="py-agent__row">
        <h2 className="st-panel__title" id="py-agent-commission">
          Commission
        </h2>
        <PayoutForm agentId={agentId} name={name} entries={unpaid.map((e) => ({ id: e.id, at: e.at.toISOString(), code: e.code, kind: e.kind, amountPaise: e.amountPaise }))} />
      </div>
      <CommissionView summary={summary} breakdown={breakdown} bps={bps} own={false} />
    </section>
  );
}
