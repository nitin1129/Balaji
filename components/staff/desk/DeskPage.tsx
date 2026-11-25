import { notFound } from 'next/navigation';
import type { SessionUser } from '@/lib/roles';
import { activeAgents, getTripDesk } from '@/lib/server/desk';
import { requestsWaiting } from '@/lib/server/requests';
import { sweepFirst } from '@/lib/server/sweep';
import TripDesk, { type DeskPrefill } from './TripDesk';

/* A trip's desk page, the same for every area: run-out holds are made permanent first, then the
   desk is read for the part in the address (?from=1&to=3, the whole route without). A trip the
   person may not see (a conductor's other trips) is "not found", never a hint that it exists. */

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const seqOf = (v: string, fallback: number) => (/^\d{1,3}$/.test(v) ? Number(v) : fallback);

export default async function DeskPage({
  me,
  area,
  tripId,
  searchParams,
  prefill,
}: {
  me: SessionUser;
  area: 'admin' | 'team' | 'conductor';
  tripId: string;
  searchParams: { from?: string | string[]; to?: string | string[] };
  prefill?: DeskPrefill;
}) {
  const id = /^\d{1,15}$/.test(tripId) ? Number(tripId) : 0;
  if (!id) notFound();
  await sweepFirst(new Date(), id);
  const [desk, agents, waiting] = await Promise.all([getTripDesk(id, seqOf(one(searchParams.from), 0), seqOf(one(searchParams.to), 999), me), activeAgents(), requestsWaiting(me)]);
  if (!desk) notFound();
  // this trip's requests that are this person's to decide
  const requests = waiting.filter((r) => r.tripId === id);
  return <TripDesk desk={desk} area={area} agents={agents.map((a) => ({ id: a.id, name: a.name }))} prefill={prefill} requests={requests} />;
}
