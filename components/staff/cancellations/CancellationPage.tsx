import { notFound } from 'next/navigation';
import type { SessionUser } from '@/lib/roles';
import { getCancellation } from '@/lib/server/cancellations';
import CancellationDetail from './CancellationDetail';
import { cxBackHref } from './href';
import '@/styles/staff/cancellations.css';

/* One cancellation's page for admin and the ticket team. One the person may not see is "not found".
   `back` is the list's view it was opened from, so the back arrow returns to it. */

export default async function CancellationPage({ me, area, id, back }: { me: SessionUser; area: 'admin' | 'team'; id: string; back: string }) {
  const n = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  if (!n) notFound();
  const detail = await getCancellation(n, me);
  if (!detail) notFound();
  const listBase = `/${area}/cancellations`;
  return <CancellationDetail detail={detail} area={area} backHref={cxBackHref(listBase, back)} canRefund={me.role === 'admin' || me.role === 'team'} />;
}
