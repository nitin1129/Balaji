import { currentUser } from '@/lib/server/guard';
import { checkIn, liveCount, shownCount } from '@/lib/server/listeners';

/*
 * The radio's "on board" count. POST is a radio page checking in (body: its id, as text so the
 * browser sends it without a preflight); GET only reads. Everyone gets `count` (real + drift);
 * a signed-in admin also gets `real`. With the radio on its own address (RADIO_URL), that address
 * may call here with the visitor's cookies (same site), so an admin there sees the real count too.
 */

export const dynamic = 'force-dynamic';

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin');
  const radio = process.env.RADIO_URL;
  if (!origin || !radio) return {};
  try {
    if (new URL(radio).origin !== origin) return {};
  } catch {
    return {};
  }
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' };
}

async function answer(request: Request) {
  const me = await currentUser().catch(() => null);
  const now = Date.now();
  const body: { count: number; real?: number } = { count: shownCount(now) };
  if (me?.role === 'admin') body.real = liveCount(now);
  return Response.json(body, { headers: { 'Cache-Control': 'no-store', ...corsHeaders(request) } });
}

export async function GET(request: Request) {
  return answer(request);
}

export async function POST(request: Request) {
  const id = (await request.text().catch(() => '')).trim().slice(0, 64);
  checkIn(id);
  return answer(request);
}

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: { ...corsHeaders(request), 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '600' } });
}
