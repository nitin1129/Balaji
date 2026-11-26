import '@/styles/chat.css';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ChatPanelById } from '@/components/chat/ChatPanel';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { telOf } from '@/components/staff/agents/AgentInbox';
import { PersonIcon, PhoneIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatPhone } from '@/lib/format';
import { openTripThread, tripForChat } from '@/lib/server/chat';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Chat with the conductor · Bus Radio agent' };

/**
 * /agent/trips/12/chat: this agent's chat with trip 12's conductor, and nobody else's. The thread is
 * keyed by (trip, agent): another agent opening the same trip gets their own. A trip with no conductor
 * says so (an earlier chat stays readable). A trip that is not there: 404.
 */
export default async function AgentTripChat({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('agent');
  const { id } = await params;
  const tripId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const trip = tripId ? await tripForChat(tripId) : null;
  if (!trip) notFound();
  const threadId = await openTripThread(trip.tripId, me);
  const when = `${formatIstDate(trip.departAt)}, ${formatIstTime(trip.departAt)}`;
  const status = trip.status === 'cancelled' ? ' This trip is cancelled.' : trip.status === 'departed' ? ' This bus has left.' : '';

  return (
    <div className="sf-page">
      <PageHeader
        title={trip.conductor ? `Chat with ${trip.conductor.name}` : 'Chat with the conductor'}
        description={`${trip.routeName}, ${trip.busCode}, leaving ${when}.${status}`}
        actions={
          trip.conductor?.phone ? (
            <a className="ag-tel" href={telOf(trip.conductor.phone)}>
              <PhoneIcon />
              {formatPhone(trip.conductor.phone)}
              <span className="sr-only">, call {trip.conductor.name}</span>
            </a>
          ) : null
        }
      />
      {!trip.conductor ? (
        <EmptyState icon={PersonIcon} title="No conductor assigned yet">
          Bus Radio has not put a conductor on this trip. Once they do, you can chat with them here.
        </EmptyState>
      ) : null}
      {threadId ? (
        <div className="ag-chat-wrap">
          <ChatPanelById threadId={threadId} />
        </div>
      ) : trip.conductor ? (
        <EmptyState icon={PersonIcon} title="Chat closed">
          This trip is no longer on sale, so a new chat cannot start here.
        </EmptyState>
      ) : null}
    </div>
  );
}
