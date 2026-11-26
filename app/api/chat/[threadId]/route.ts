import { afterId } from '@/lib/domain/chat';
import { canUseThread, markRead, messagesAfter } from '@/lib/server/chat';
import { currentUser } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';

/*
 * GET /api/chat/12?after=40&seen=1: the thread's messages after id 40 (with no `after`, the latest
 * 200), and whether the viewer may write. `seen=1` (the chat is on screen) marks them read.
 * The open chat calls this every 4 s, every 20 s while the tab is hidden. Signed out: 401; a thread
 * the viewer may not use, or one that is not there: 404, with nothing in the body either way.
 */

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, { params }: { params: Promise<{ threadId: string }> }): Promise<Response> {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401, headers: HEADERS });
  const { threadId: raw } = await params;
  const threadId = /^\d{1,15}$/.test(raw) ? Number(raw) : 0;
  try {
    const access = threadId ? await canUseThread(threadId, me) : null;
    if (!access) return new Response(null, { status: 404, headers: HEADERS });
    const url = new URL(request.url);
    const after = afterId(url.searchParams.get('after'));
    const messages = (await messagesAfter(threadId, after, me)) ?? [];
    const last = messages.length ? messages[messages.length - 1].id : after;
    if (url.searchParams.get('seen') === '1' && last > 0) await markRead(threadId, me, last);
    return Response.json({ access, messages }, { headers: HEADERS });
  } catch (error) {
    logError('Reading a chat failed', error);
    return new Response(null, { status: 500, headers: HEADERS });
  }
}
