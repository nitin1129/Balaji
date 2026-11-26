import { servePaymentFile } from '@/lib/server/chat';
import { currentUser } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';

/*
 * GET /files/payments/<name>: a payment screenshot sent in a chat (UPLOAD_DIR/private/payments/).
 * The public /uploads route refuses private/; this is the only way to them. Signed out: 401.
 * Admin and the team, the trip's conductor, and the people of the thread it was sent in get it;
 * anyone else gets the same 404 as a missing file. Never cached, never sniffed.
 */

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401, headers: HEADERS });
  const { path: segments } = await params;
  if (!Array.isArray(segments) || segments.length !== 1) return new Response('Not found', { status: 404, headers: HEADERS });
  try {
    return await servePaymentFile(segments[0], me);
  } catch (error) {
    logError('Serving a payment screenshot failed', error);
    return new Response('Something went wrong', { status: 500, headers: HEADERS });
  }
}
