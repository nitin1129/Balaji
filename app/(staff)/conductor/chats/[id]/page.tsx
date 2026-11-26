import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ChatPanelById } from '@/components/chat/ChatPanel';
import PageHeader from '@/components/staff/PageHeader';
import { formatIstDate, formatIstTime } from '@/lib/format';
import { conductorThread } from '@/lib/server/chat';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Chat · Bus Radio conductor' };

type Props = { params: Promise<{ id: string }> };

/** /conductor/chats/12: one chat with an agent. Another conductor's chat, or none: 404. */
export default async function ConductorChat({ params }: Props) {
  const me = await requireRole('conductor');
  const { id: raw } = await params;
  const id = /^\d{1,15}$/.test(raw) ? Number(raw) : 0;
  const t = id ? await conductorThread(id, me) : null;
  if (!t) notFound();
  return (
    <>
      <PageHeader
        title={`${t.agent}, ${t.fromCity} to ${t.toCity}`}
        description={`${t.routeName}, leaving ${formatIstDate(t.departAt)} at ${formatIstTime(t.departAt)}.`}
      />
      <div style={{ maxWidth: '44rem' }}>
        <ChatPanelById threadId={t.threadId} />
      </div>
    </>
  );
}
