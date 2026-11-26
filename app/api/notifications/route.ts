import { currentUser } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { listNotices, markNoticesRead } from '@/lib/server/notifications';

/*
 * GET /api/notifications: the signed-in person's latest 20 notices and the unread count (the bell).
 * POST { ids: [1, 2] } or { all: true }: mark them read. Only ever the person's own; signed out: 401.
 * A POST from another site is refused (403): browsers send Origin on every POST.
 */

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store' };

export async function GET(): Promise<Response> {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401, headers: HEADERS });
  try {
    return Response.json(await listNotices(me, 20), { headers: HEADERS });
  } catch (error) {
    logError('Reading notices failed', error);
    return new Response(null, { status: 500, headers: HEADERS });
  }
}

/** The request came from a page of this site. */
function sameSite(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') === 'same-origin';
  try {
    return new URL(origin).host === (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host);
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401, headers: HEADERS });
  if (!sameSite(request)) return new Response(null, { status: 403, headers: HEADERS });
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return new Response(null, { status: 400, headers: HEADERS });
  }
  const body = (input ?? {}) as { ids?: unknown; all?: unknown };
  const ids = body.all === true ? 'all' : Array.isArray(body.ids) ? body.ids.filter((n): n is number => typeof n === 'number') : null;
  if (!ids) return new Response(null, { status: 400, headers: HEADERS });
  try {
    await markNoticesRead(me, ids);
    return Response.json(await listNotices(me, 20), { headers: HEADERS });
  } catch (error) {
    logError('Marking notices read failed', error);
    return new Response(null, { status: 500, headers: HEADERS });
  }
}
