import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import QueueList from '@/components/staff/queue/QueueList';
import { listQueue } from '@/lib/server/enquiry-queue';
import { requireRole } from '@/lib/server/guard';
import { sweepFirst } from '@/lib/server/sweep';

export const metadata: Metadata = { title: 'Enquiries · Bus Radio admin' };

/** Customers' open enquiries, boarding soonest first: pick one up, hold its seats, issue the ticket. */
export default async function EnquiriesPage() {
  const me = await requireRole('admin');
  const now = new Date();
  // run-out holds and enquiries whose bus has left are tidied first
  await sweepFirst(now);
  const items = await listQueue(me, now);
  const fresh = items.filter((q) => !q.claimedBy && q.side === 'team').length;
  const withAgents = items.filter((q) => !q.claimedBy && q.side === 'agents').length;
  return (
    <div className="sf-page qu-page">
      <PageHeader title="Enquiries" description={items.length === 0 ? 'Customers asking for seats.' : `${items.length} open, ${fresh} waiting for the team${withAgents ? `, ${withAgents} still with agents` : ''}. Boarding today or tomorrow comes first.`} />
      <section className="st-panel" aria-labelledby="qu-open">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="qu-open">
            Open enquiries
          </h2>
          <span className="st-panel__meta">Boarding soonest first</span>
        </div>
        <QueueList items={items} me={me} base="/admin" now={now} />
      </section>
    </div>
  );
}
