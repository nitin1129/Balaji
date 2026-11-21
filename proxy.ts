import NextAuth, { type NextAuthRequest } from 'next-auth';
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from 'next/server';
import { baseAuthConfig } from '@/lib/auth.config';

/*
 * Next 16's request interception file (it was `middleware.ts` before 16). Two cheap jobs, on the
 * signed-in areas and the booking pages only (the radio never passes through here):
 *  1. pass the requested path on as `x-pathname`, so a page can send someone to
 *     /login?next=<that path> (pages cannot see their own URL otherwise);
 *  2. send signed-out visitors of /admin, /team, /conductor, /agent and /account straight to /login.
 * It only looks at the session cookie. The real check, role and all, is requireRole() inside
 * each page and server action.
 */

const { auth } = NextAuth(baseAuthConfig);

const SIGNED_IN_AREA = /^\/(admin|team|conductor|agent|account)(\/|$)/;

function withPath(req: NextRequest): Headers {
  const headers = new Headers(req.headers);
  // always overwrite: a visitor cannot choose this value
  headers.set('x-pathname', req.nextUrl.pathname + req.nextUrl.search);
  return headers;
}

function signedInOnly(req: NextAuthRequest, _event: NextFetchEvent) {
  if (!req.auth?.user) {
    const login = new URL('/login', req.nextUrl.origin);
    login.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(login);
  }
  return NextResponse.next({ request: { headers: withPath(req) } });
}

// With a config built per request (a function), next-auth hands the wrapped proxy back inside a
// promise, although its types say a plain function. Promise.resolve() accepts either shape.
const guardArea: Promise<NextMiddleware> = Promise.resolve(auth(signedInOnly));

export default async function proxy(req: NextRequest, event: NextFetchEvent) {
  if (SIGNED_IN_AREA.test(req.nextUrl.pathname)) return (await guardArea)(req, event);
  return NextResponse.next({ request: { headers: withPath(req) } });
}

export const config = {
  // the signed-in areas and the booking pages (which send people to sign in); nothing else
  matcher: ['/admin/:path*', '/team/:path*', '/conductor/:path*', '/agent/:path*', '/account/:path*', '/book/:path*'],
};
