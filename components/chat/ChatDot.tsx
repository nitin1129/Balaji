'use client';

import '@/styles/chat.css';
import { useCallback, useState } from 'react';
import { BADGE_POLL_MS } from '@/lib/domain/chat';
import { usePoll } from './usePoll';

/**
 * A small red dot on the customer's "My trips" link while a chat has an answer they have not read.
 * Asks GET /api/badges every 30 s while the page is seen (every 2 minutes while hidden).
 */
export default function ChatDot() {
  const [unread, setUnread] = useState(0);
  const tick = useCallback(async () => {
    const res = await fetch('/api/badges', { cache: 'no-store', credentials: 'same-origin' });
    if (res.status === 401) return false;
    if (res.ok) setUnread(Number(((await res.json()) as { chats?: number }).chats) || 0);
    return true;
  }, []);
  usePoll(tick, BADGE_POLL_MS, BADGE_POLL_MS * 4);
  if (unread <= 0) return null;
  return (
    <>
      <span className="ch-dot" aria-hidden="true" />
      <span className="ch-sr">, {unread === 1 ? 'a new message' : `${unread} new messages`}</span>
    </>
  );
}
