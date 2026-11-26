'use client';

import { useCallback, useEffect, useState } from 'react';
import { BADGE_POLL_MS } from '@/lib/domain/chat';
import { usePoll } from './usePoll';

/**
 * The unread count on the customer's Chats tab. Asks GET /api/badges at once, then every 30 s while
 * the page is seen (every 2 minutes while hidden). Nothing shows at zero; screen readers hear the
 * count after the tab's name ("Chats, 2 unread").
 */
export default function ChatBadge({ className = 'bk-badge' }: { className?: string }) {
  const [unread, setUnread] = useState(0);
  const tick = useCallback(async () => {
    const res = await fetch('/api/badges', { cache: 'no-store', credentials: 'same-origin' });
    if (res.status === 401) return false;
    if (res.ok) setUnread(Number(((await res.json()) as { chats?: number }).chats) || 0);
    return true;
  }, []);
  useEffect(() => {
    void tick().catch(() => undefined);
  }, [tick]);
  usePoll(tick, BADGE_POLL_MS, BADGE_POLL_MS * 4);
  if (unread <= 0) return null;
  return (
    <span className={className}>
      <span aria-hidden="true">{unread > 99 ? '99+' : unread}</span>
      <span className="bk-visually-hidden">, {unread} unread</span>
    </span>
  );
}
