import { requireRole } from '@/lib/server/guard';
import { isThumbRequest, serveCrewFile } from '@/lib/server/crew-documents';
import { logError } from '@/lib/server/log';

/*
 * Crew photos and copies of crew documents (UPLOAD_DIR/private/crew/), for admins only. The public
 * /uploads route refuses private/; this is the only way to them. requireRole comes first: signed out
 * goes to /login, any other role gets 403, before a path is even looked at.
 */

export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const me = await requireRole('admin');
  const { path: segments } = await params;
  try {
    // a thumbnail on the crew page is still admin-only and never cached, just not logged as a look
    return await serveCrewFile(segments, me.id, undefined, { thumb: isThumbRequest(request.url) });
  } catch (error) {
    logError('Serving a crew file failed', error);
    return new Response('Something went wrong', { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
