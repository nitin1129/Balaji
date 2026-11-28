import NextAuth, { type NextAuthRequest } from 'next-auth';
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from 'next/server';
import { baseAuthConfig } from '@/lib/auth.config';
import { routeBySite } from '@/lib/site-routing';

/*
 * Next 16's request interception file (it was `middleware.ts` before 16). First the site split (radio
 * and booking on two addresses, lib/site-routing.ts), then two cheap jobs:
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
  // radio and booking on two addresses, when RADIO_URL is set (lib/site-routing.ts)
  const site = routeBySite({
    // behind the host's CDN the address the visitor typed comes as x-forwarded-host
    host: req.headers.get('x-forwarded-host')?.split(',')[0].trim() ?? req.headers.get('host'),
    path: req.nextUrl.pathname,
    search: req.nextUrl.search,
    appUrl: process.env.APP_URL,
    radioUrl: process.env.RADIO_URL,
  });
  if (site.kind === 'redirect') return NextResponse.redirect(new URL(site.url, req.url), 307);
  if (site.kind === 'rewrite') {
    return NextResponse.rewrite(new URL(site.path + req.nextUrl.search, req.url), { request: { headers: withPath(req) } });
  }

  if (SIGNED_IN_AREA.test(req.nextUrl.pathname)) return (await guardArea)(req, event);
  return NextResponse.next({ request: { headers: withPath(req) } });
}

export const config = {
  // every page (the site split above needs to see them all); never Next's own files, the API, or
  // a file with an extension (songs, pictures, icons), which are served on either address
  matcher: ['/((?!_next/|api/|.*\\.[^/]+$).*)'],
};
