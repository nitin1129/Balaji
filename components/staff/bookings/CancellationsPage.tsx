import PageHeader from '@/components/staff/PageHeader';
import { tierLines } from '@/lib/domain/refunds';
import type { SessionUser } from '@/lib/roles';
import { listCancellations } from '@/lib/server/cancellations';
import { getSettings } from '@/lib/server/settings';
import CancellationsTab from './CancellationsTab';
import '@/styles/staff/cancellations.css';

/* The Cancellations queue for admin and the ticket team: what to decide, what to pay back, what is done. */

export default async function CancellationsPage({ me, base }: { me: SessionUser; base: '/admin' | '/team' }) {
  const [rows, rules] = await Promise.all([listCancellations({}, me), getSettings()]);
  return (
    <div className="sf-page cx-page">
      <PageHeader
        title="Cancellations"
        description={`Approve to free the seats at once, then pay the refund back by UPI and record it. Refunds by the tiers: ${tierLines(rules.cancellationTiers).join('; ')}.`}
      />
      <CancellationsTab rows={rows} base={base} canRefund={me.role === 'admin' || me.role === 'team'} now={Date.now()} />
    </div>
  );
}
