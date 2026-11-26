import { notFound } from 'next/navigation';
import type { SessionUser } from '@/lib/roles';
import { activeAgents, getTripDesk } from '@/lib/server/desk';
import { enquiryForDesk } from '@/lib/server/enquiry-desk';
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
  holdOnly,
  viewOnly,
  embedded,
}: {
  me: SessionUser;
  area: 'admin' | 'team' | 'conductor';
  tripId: string;
  searchParams: { from?: string | string[]; to?: string | string[]; enquiry?: string | string[] };
  prefill?: DeskPrefill;
  /** The booking stops at the hold: the payment is taken and checked elsewhere (the team's enquiry workspace). */
  holdOnly?: boolean;
  /** The live map only, with no booking panel (who sits where; nothing is sold from here). */
  viewOnly?: boolean;
  /** Inside another page: no page header and no stop pickers (that page names the trip and the part). */
  embedded?: boolean;
}) {
  const id = /^\d{1,15}$/.test(tripId) ? Number(tripId) : 0;
  if (!id) notFound();
  await sweepFirst(new Date(), id);
  // ?enquiry=12: the desk starts with that enquiry's part, seats, passengers and contact (whoever
  // picked it up, or an admin, or the trip's conductor for an agent's; anyone else gets the plain desk)
  const enquiryId = /^\d{1,15}$/.test(one(searchParams.enquiry)) ? Number(one(searchParams.enquiry)) : 0;
  const fromEnquiry = enquiryId ? await enquiryForDesk(enquiryId, me) : null;
  const asked = fromEnquiry && fromEnquiry.tripId === id ? fromEnquiry : null;
  if (asked) {
    prefill = { enquiryId: asked.enquiryId, phone: asked.phone, email: asked.email ?? undefined, passengers: asked.passengers, seats: asked.seats, agentId: asked.agentId ?? undefined };
  }
  const fromSeq = asked ? asked.fromSeq : seqOf(one(searchParams.from), 0);
  const toSeq = asked ? asked.toSeq : seqOf(one(searchParams.to), 999);
  const [desk, agents, waiting] = await Promise.all([getTripDesk(id, fromSeq, toSeq, me), activeAgents(), requestsWaiting(me)]);
  if (!desk) notFound();
  // this trip's requests that are this person's to decide
  const requests = waiting.filter((r) => r.tripId === id);
  return (
    <TripDesk
      desk={desk}
      area={area}
      agents={agents.map((a) => ({ id: a.id, name: a.name }))}
      prefill={prefill}
      requests={requests}
      holdOnly={holdOnly}
      viewOnly={viewOnly}
      embedded={embedded}
    />
  );
}
