import { cache } from 'react';
import { headers } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { roleAllowed, safeNext, type Role, type SessionUser } from '@/lib/roles';
import { getSessionUser } from '@/lib/server/users';

/** The path being asked for, as the proxy saw it (`x-pathname`). Only ever used as a same-site `next`. */
export async function currentPath(): Promise<string | null> {
  return safeNext((await headers()).get('x-pathname'));
}

/** The login link that brings someone back here afterwards. */
export function loginHref(next: string | null): string {
  return next ? `/login?next=${encodeURIComponent(next)}` : '/login';
}

/**
 * The person signed in, whatever their role, read fresh from the database once per request:
 * null when signed out, when the account has since been disabled or removed, or when its password
 * was reset after this session signed in (the session version moved on). The role is
 * the database's, not the cookie's, so a changed role counts at once.
 */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth();
  const id = session?.user?.id;
  if (typeof id !== 'number') return null;
  // a reset password or a disabled account raised the version: this session is over
  return getSessionUser(id, typeof session?.sv === 'number' ? session.sv : 0);
});

/**
 * The real check for every signed-in page and server action. Signed out: off to /login, coming
 * back here after. Signed in with another role: the 403 page. Otherwise the person.
 * Customers and agents are never listed for the staff areas, so they never pass.
 */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const me = await currentUser();
  if (!me) redirect(loginHref(await currentPath()));
  if (!roleAllowed(me.role, roles)) forbidden();
  return me;
}
