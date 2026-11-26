import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import CommissionView from '@/components/staff/commission/CommissionView';
import { commissionBreakdown, commissionSummary, rateFor } from '@/lib/server/commission';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/payments.css';

export const metadata: Metadata = { title: 'Commission · Bus Radio agent' };

/* The agent's own commission: only theirs, by the signed-in id. */
export default async function AgentCommission() {
  const me = await requireRole('agent');
  const [summary, breakdown, bps] = await Promise.all([commissionSummary(me.id), commissionBreakdown(me.id), rateFor(me.id)]);
  return (
    <div className="sf-page py-page">
      <PageHeader title="Commission" description="What you earn on the bookings you send, and what Bus Radio has paid you." />
      <CommissionView summary={summary} breakdown={breakdown} bps={bps} />
    </div>
  );
}
