import { unreadTotal } from '@/lib/server/chat';
import { currentUser } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { navBadges, unreadNotices } from '@/lib/server/notifications';

/*
 * GET /api/badges: the counts on the signed-in person's sidebar items, their unread notices (the
 * bell) and, for a customer, their unread chat messages (the dot on My trips). Only their own.
 * Polled every 30 s while the page is seen. Signed out: 401.
 */

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store' };

export async function GET(): Promise<Response> {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401, headers: HEADERS });
  try {
    if (me.role === 'customer') return Response.json({ nav: {}, notices: 0, chats: await unreadTotal(me) }, { headers: HEADERS });
    const [nav, notices] = await Promise.all([navBadges(me), unreadNotices(me)]);
    return Response.json({ nav, notices, chats: 0 }, { headers: HEADERS });
  } catch (error) {
    logError('Reading the badges failed', error);
    return new Response(null, { status: 500, headers: HEADERS });
  }
}
