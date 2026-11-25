import { createHash, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';
import { sweepExpired } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';

/*
 * GET /api/cron/sweep: lets run-out seat holds go for good (sweepExpired). Called by the hosting
 * cron every 5 minutes with the header `x-cron-key: <CRON_SECRET>`. Without CRON_SECRET set, or
 * without the right key, it is a plain 404, the same as any address that is not there.
 */

/** The key compared in constant time (both sides hashed first, so their lengths never show). */
function rightKey(given: string | null, secret: string | undefined): boolean {
  if (!secret || !given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });

export async function GET(request: Request): Promise<Response> {
  if (!rightKey(request.headers.get('x-cron-key'), env.CRON_SECRET)) return NOT_FOUND();
  try {
    const swept = await sweepExpired(new Date());
    return Response.json({ ok: true, ...swept }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    logError('cron sweep failed', error);
    return Response.json({ ok: false }, { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}
