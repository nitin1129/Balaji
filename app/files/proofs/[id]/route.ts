import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { serveProofImage } from '@/lib/server/payments';

/*
 * A payment screenshot waiting in "Payments to check" (UPLOAD_DIR/private/..., never /uploads), for
 * admin, the ticket team and the trip's conductor. requireRole comes first: signed out goes to
 * /login, any other role gets 403, before the id is even looked at.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('admin', 'team', 'conductor');
  const { id } = await params;
  try {
    return await serveProofImage(/^\d{1,15}$/.test(id) ? Number(id) : 0, me);
  } catch (error) {
    logError('Serving a payment screenshot failed', error);
    return new Response('Something went wrong', { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
