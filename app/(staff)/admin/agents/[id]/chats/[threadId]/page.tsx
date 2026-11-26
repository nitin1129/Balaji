import '@/styles/chat.css';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ChatPanelById } from '@/components/chat/ChatPanel';
import PageHeader from '@/components/staff/PageHeader';
import { formatIstDate, formatIstTime } from '@/lib/format';
import { getAgent } from '@/lib/server/agents';
import { tripForChat, tripThreadInfo } from '@/lib/server/chat';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Agent chat · Bus Radio admin' };

/** /admin/agents/3/chats/12: admin reads an agent's chat with a trip's conductor. Read only. */
export default async function AdminAgentChat({ params }: { params: Promise<{ id: string; threadId: string }> }) {
  const me = await requireRole('admin');
  const { id, threadId: rawThread } = await params;
  const agentId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const threadId = /^\d{1,15}$/.test(rawThread) ? Number(rawThread) : 0;
  const info = threadId ? await tripThreadInfo(threadId, me) : null;
  if (!info || info.agentId !== agentId) notFound();
  const [agent, trip] = await Promise.all([getAgent(agentId), tripForChat(info.tripId)]);
  if (!agent || !trip) notFound();
  return (
    <div className="sf-page">
      <PageHeader
        title={`${agent.name} and ${trip.conductor?.name ?? 'the conductor'}`}
        description={`${trip.routeName}, ${trip.busCode}, leaving ${formatIstDate(trip.departAt)} at ${formatIstTime(trip.departAt)}. You can read this chat; the agent and the conductor write in it.`}
      />
      <div className="ag-chat-wrap">
        <ChatPanelById threadId={threadId} />
      </div>
    </div>
  );
}
