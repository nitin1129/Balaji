import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { SeatIcon } from '@/components/icons';
import { escalationSentence } from '@/lib/domain/settings';
import type { SessionUser } from '@/lib/roles';
import { requestsWaiting } from '@/lib/server/requests';
import { getSettings } from '@/lib/server/settings';
import { sweepFirst } from '@/lib/server/sweep';
import RequestsBoard from './RequestsBoard';

/* The Seat requests page, the same in every area: run-out holds are made permanent first (their
   requests lapse), then the requests waiting for this person are listed. The conductor answers his
   own trips' at once; admin and the team see the ones he has not answered in time. */

export default async function RequestsPage({
  me,
  base,
  title = 'Seat requests',
  hint,
}: {
  me: SessionUser;
  base: '/admin' | '/team' | '/conductor';
  /** The page's name in this area (the team calls them Conductor requests). */
  title?: string;
  /** Said first, before who decides and when. */
  hint?: string;
}) {
  await sweepFirst();
  const [cards, rules] = await Promise.all([requestsWaiting(me), getSettings()]);
  const conductor = me.role === 'conductor';
  const description = conductor
    ? 'Seats the team asked for that are free for only part of the way. Approve with a second seat for the rest, or decline.'
    : `${hint ?? 'Requests the conductor has not answered in time.'} ${escalationSentence(rules)} Whoever answers first decides.`;
  return (
    <div className="sf-page rq-page">
      <PageHeader title={title} description={description} />
      <RequestsBoard
        cards={cards}
        view={conductor ? 'conductor' : 'team'}
        base={base}
        empty={
          <section className="st-panel">
            <EmptyState icon={SeatIcon} title={conductor ? 'Nothing to decide' : 'No request is waiting on you'}>
              {conductor
                ? 'When the team picks a seat that is free for only part of the way on one of your trips, it comes here for you to decide.'
                : 'Requests come here once the conductor has not answered in time. The ones still with the conductor show on each booking.'}
            </EmptyState>
          </section>
        }
      />
    </div>
  );
}
