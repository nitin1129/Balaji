import type { SessionUser } from '@/lib/roles';
import { paymentsToCheck } from '@/lib/server/payments';
import { sweepFirst } from '@/lib/server/sweep';
import { mayEditUpi } from '@/lib/server/upi';
import Button from '../Button';
import PageHeader from '../PageHeader';
import MoneyTabs from '../pay/MoneyTabs';
import PaymentsQueue from './PaymentsQueue';
import '@/styles/staff/payments.css';

/* Payments to check for any area: all of them for admin and the team, his own trips' for a conductor.
   Run-out holds are made permanent first, so "Seats lost" is true. */

export default async function PaymentsPage({ me, area }: { me: SessionUser; area: 'admin' | 'team' | 'conductor' }) {
  await sweepFirst();
  const now = new Date();
  const [proofs, canEdit] = await Promise.all([paymentsToCheck(me, now), area === 'admin' ? Promise.resolve(false) : mayEditUpi(me)]);
  const base = `/${area}`;
  return (
    <div className="sf-page py-page">
      <PageHeader
        title="Payments to check"
        description={
          area === 'conductor'
            ? 'Screenshots for your trips. Compare, type the UTR, confirm: the ticket goes out.'
            : 'Oldest first. Compare each screenshot with the amount and UPI ID, type the UTR and confirm: the ticket goes out.'
        }
        actions={canEdit ? <Button href={`${base}/upi`}>UPI IDs</Button> : undefined}
      />
      {area === 'admin' ? <MoneyTabs current="/admin/payments" /> : null}
      <PaymentsQueue proofs={proofs} base={base} now={now.toISOString()} />
    </div>
  );
}
