import { maySendScreenshot, showsSuggestions, type AnyThreadKind, type ThreadKind } from '@/lib/domain/chat';
import type { SessionUser } from '@/lib/roles';
import { enquiryThreadAccess, markRead, messagesAfter, openThread, threadInfo } from '@/lib/server/chat';
import { currentUser } from '@/lib/server/guard';
import ChatClient from './ChatClient';

/*
 * The chat for an enquiry, to drop into any page: <ChatPanel enquiryId={12} thread="customer" />.
 * A server component: it works out who is looking and what they may do (lib/server/chat.ts), and
 * renders nothing at all for someone who may not see the thread. Someone who may write opens the
 * thread on first view; someone who may only read (admin, while an agent has the enquiry) sees it
 * without a composer. Polling and sending happen in ChatClient.
 */

type Copy = { title: string; who: string; readNote: string; emptyNote: string };

function copyFor(kind: AnyThreadKind, me: SessionUser): Copy {
  if (kind === 'trip') {
    if (me.role === 'conductor') {
      return {
        title: 'Chat with the agent',
        who: 'Only this agent sees these messages. Admin can read them.',
        readNote: 'You can read this chat.',
        emptyNote: 'No messages yet.',
      };
    }
    if (me.role === 'agent') {
      return {
        title: 'Chat with the conductor',
        who: 'Only this bus’s conductor sees these messages. Admin can read them.',
        readNote: 'This trip has no conductor right now, so you cannot write. You can still read the chat.',
        emptyNote: 'No messages yet. Ask about seats on this bus, boarding points or timings.',
      };
    }
    return {
      title: 'Agent and conductor',
      who: 'Between the agent and this trip’s conductor.',
      readNote: 'You can read this chat. The agent and the conductor write in it.',
      emptyNote: 'No messages yet.',
    };
  }
  if (kind === 'conductor') {
    if (me.role === 'conductor') {
      return {
        title: 'Chat with the agent',
        who: 'The agent who has this enquiry sees these messages.',
        readNote: 'The agent no longer has this enquiry, so this chat is closed. You can still read it.',
        emptyNote: 'No messages yet. The agent asks here about seats on your trip.',
      };
    }
    return {
      title: me.role === 'agent' ? 'Chat with the conductor' : 'Agent and conductor',
      who: me.role === 'agent' ? 'The trip’s conductor sees these messages. Forward the customer’s payment screenshot here.' : 'Between the agent and the trip’s conductor.',
      readNote: 'You can read this chat. The agent and the conductor write in it.',
      emptyNote: me.role === 'agent' ? 'No messages yet. Ask the conductor about seats, or forward a payment screenshot.' : 'No messages yet.',
    };
  }
  if (me.role === 'customer') {
    return {
      title: 'Chat with us',
      who: 'Ask about this enquiry. Once you have paid, send the payment screenshot here.',
      readNote: '',
      emptyNote: 'No messages yet. Write to us here and we answer on this page.',
    };
  }
  return {
    title: 'Chat with the customer',
    who: 'The customer sees every message here, on their enquiry page.',
    readNote: 'An agent has this enquiry, so they answer the customer. You can read along.',
    emptyNote: 'No messages yet. Tap a question below, or write your own.',
  };
}

async function render(threadId: number | null, kind: AnyThreadKind, me: SessionUser, access: 'write' | 'read') {
  const initial = threadId ? ((await messagesAfter(threadId, 0, me)) ?? []) : [];
  const last = initial.length ? initial[initial.length - 1].id : 0;
  if (threadId && last) await markRead(threadId, me, last);
  const copy = copyFor(kind, me);
  return (
    <ChatClient
      threadId={threadId}
      kind={kind}
      me={{ id: me.id, role: me.role }}
      access={access}
      initial={initial}
      title={copy.title}
      who={copy.who}
      readNote={copy.readNote}
      emptyNote={copy.emptyNote}
      suggestions={showsSuggestions(kind, me.role)}
      screenshots={maySendScreenshot(kind, me.role)}
    />
  );
}

export default async function ChatPanel({ enquiryId, thread }: { enquiryId: number; thread: ThreadKind }) {
  const me = await currentUser();
  if (!me) return null;
  const access = await enquiryThreadAccess(enquiryId, thread, me);
  if (!access) return null;
  const opened = await openThread(enquiryId, thread, me);
  return render(opened?.threadId ?? null, thread, me, access);
}

/** The same panel by thread id (the conductor's chat page). Nothing for someone who may not see it. */
export async function ChatPanelById({ threadId }: { threadId: number }) {
  const me = await currentUser();
  if (!me) return null;
  const info = await threadInfo(threadId, me);
  if (!info) return null;
  return render(threadId, info.kind, me, info.access);
}
