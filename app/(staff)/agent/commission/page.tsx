import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import CommissionView from '@/components/staff/commission/CommissionView';
import { bpsWords } from '@/lib/domain/upi';
import { commissionSummary, rateFor } from '@/lib/server/commission';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/payments.css';

export const metadata: Metadata = { title: 'Commission · Bus Radio agent' };

/* The agent's own commission: only theirs, by the signed-in id. */
export default async function AgentCommission() {
  const me = await requireRole('agent');
  const [summary, bps] = await Promise.all([commissionSummary(me.id), rateFor(me.id)]);
  return (
    <div className="sf-page py-page">
      <PageHeader title="Commission" description="What you earn on the bookings you send, and what Bus Radio has paid you." />
      <CommissionView summary={summary} rateWords={`Your rate: ${bpsWords(bps)} of each ticket’s total, counted when the customer pays. A cancelled booking takes its commission back.`} />
    </div>
  );
}
