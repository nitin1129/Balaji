import '@/styles/chat.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChatIcon } from '@/components/chat/icons';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { formatIstDateTime } from '@/lib/format';
import { agentChats } from '@/lib/server/chat';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Chats · Bus Radio agent' };

/** /agent/chats: every chat this agent is in (with conductors, and with customers on their enquiries), latest first. */
export default async function AgentChats() {
  const me = await requireRole('agent');
  const chats = await agentChats(me);
  const now = new Date();
  return (
    <div className="sf-page">
      <PageHeader title="Chats" description="Your chats with each bus’s conductor, and with the customers on your enquiries." />
      {chats.length === 0 ? (
        <EmptyState icon={ChatIcon} title="No chats yet" action={
            <Button variant="secondary" href="/agent/trips">
              Find a trip
            </Button>
          }>
          Open a trip and tap Chat with the conductor to ask about seats. Your chats then show here.
        </EmptyState>
      ) : (
        <ul className="ch-threads">
          {chats.map((c) => (
            <li key={c.threadId}>
              <Link className="ch-thread" href={c.href}>
                <span className="ch-thread__what">
                  <span className="ch-thread__title">{c.title}</span>
                  <span className="ch-thread__sub">
                    {c.sub}
                    {c.lastAt ? `. ${formatIstDateTime(c.lastAt, now)}` : ''}
                  </span>
                  {c.preview ? <span className="ch-thread__sub ag-chat-preview">{c.preview}</span> : null}
                </span>
                {c.unread > 0 ? (
                  <span className="ch-thread__count">
                    {c.unread > 9 ? '9+' : c.unread}
                    <span className="sr-only"> unread</span>
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
