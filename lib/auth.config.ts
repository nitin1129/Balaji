import type { NextAuthConfig } from 'next-auth';
import { env } from '@/lib/env';
import { isRole, type SessionUser } from '@/lib/roles';
import { logError } from '@/lib/server/log';

/*
 * The part of the sign-in setup both the app and the proxy share: no database, no password
 * checks. lib/auth.ts adds the sign-in provider; proxy.ts uses this alone to read the session.
 * Built per request (a function), so the secret is read when needed, never at build time.
 */

declare module 'next-auth' {
  interface Session {
    user: SessionUser;
    /** The account's session version at sign-in; pages turn the session away once it is behind. */
    sv?: number;
  }
}

const WEEK = 7 * 24 * 60 * 60;

export function baseAuthConfig(): NextAuthConfig {
  return {
    secret: env.AUTH_SECRET,
    // the public address comes from APP_URL / the request, never a hard-coded domain
    trustHost: true,
    session: { strategy: 'jwt', maxAge: WEEK },
    pages: { signIn: '/login', error: '/login' },
    providers: [],
    logger: {
      // a wrong password is an everyday event, not a server error worth a red log line
      error(error) {
        if (error.name === 'CredentialsSignin') return;
        // its cause may be a failed query carrying the values it was sent: log it made safe
        logError('[auth]', error);
      },
    },
    callbacks: {
      jwt({ token, user }) {
        // `user` is only there on the sign-in itself: copy what the session needs into the token
        if (user) {
          const u = user as unknown as Partial<SessionUser> & { id?: string };
          token.uid = Number(u.id);
          token.role = u.role;
          token.name = u.name;
          token.busId = u.busId ?? null;
          // the session version this sign-in is good for (see getSessionUser)
          const sv = (user as { sessionVersion?: unknown }).sessionVersion;
          token.sv = typeof sv === 'number' ? sv : 0;
        }
        return token;
      },
      session({ session, token }) {
        // the cookie's role is only a hint for the proxy: pages re-read the user (currentUser)
        const id = Number(token.uid);
        const role = token.role;
        if (Number.isSafeInteger(id) && id > 0 && isRole(role)) {
          session.user = {
            id,
            role,
            name: typeof token.name === 'string' ? token.name : '',
            busId: typeof token.busId === 'number' ? token.busId : null,
          } as SessionUser & typeof session.user;
          // a cookie from before session versions existed has none: it counts as the first, 0
          session.sv = typeof token.sv === 'number' ? token.sv : 0;
        }
        return session;
      },
    },
  };
}
