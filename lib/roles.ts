/* Who is who. No database or server imports here: the login page, the 403 page and the
   proxy all read this. */

export const ROLES = ['admin', 'team', 'conductor', 'agent', 'customer'] as const;
export type Role = (typeof ROLES)[number];

/** The people who run the buses: they get accounts from the admin, never by signing up. */
export const STAFF_ROLES = ['admin', 'team', 'conductor'] as const satisfies readonly Role[];
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isRole(role: unknown): role is Role {
  return typeof role === 'string' && (ROLES as readonly string[]).includes(role);
}

export function isStaffRole(role: unknown): role is StaffRole {
  return typeof role === 'string' && (STAFF_ROLES as readonly string[]).includes(role);
}

/** What the session carries about the person signed in. */
export type SessionUser = { id: number; role: Role; name: string; busId: number | null };

/** How each role is named to people, as in "Signed in as Asha (customer)". */
export const ROLE_LABEL: Record<Role, string> = {
  admin: 'admin',
  team: 'ticket team',
  conductor: 'conductor',
  agent: 'agent',
  customer: 'customer',
};

/** A role as a title, for badges and messages: "Conductor", "Ticket team". */
export function roleTitle(role: Role): string {
  return ROLE_LABEL[role].replace(/^./, (c) => c.toUpperCase());
}

/** Who a section is for, as in "This page is for ___". */
export const ROLE_AUDIENCE: Record<Role, string> = {
  admin: 'admin staff',
  team: 'the ticket team',
  conductor: 'conductors',
  agent: 'booking agents',
  customer: 'customer accounts',
};

const HOME: Record<Role, string> = {
  admin: '/admin',
  team: '/team',
  conductor: '/conductor',
  agent: '/agent',
  customer: '/book',
};

/** Where each role starts after signing in. */
export function homeFor(role: Role): string {
  return HOME[role];
}

/**
 * The role check behind requireRole(): true only when the role is a real one and is listed.
 * A customer or an agent is never listed for the staff areas, so they never get in.
 */
export function roleAllowed(role: Role, allowed: readonly Role[]): boolean {
  return isRole(role) && allowed.includes(role);
}

/* The first part of the path, and the role whose area it is. */
const AREA: Record<string, Role> = {
  admin: 'admin',
  team: 'team',
  conductor: 'conductor',
  agent: 'agent',
  account: 'customer',
};

/** Which role a section of the site belongs to, from the first part of its path. */
export function roleForPath(pathname: string): Role | null {
  const first = pathname.split(/[/?#]/)[1] ?? '';
  return Object.hasOwn(AREA, first) ? AREA[first] : null;
}

/** A stand-in origin for checking that a path stays on this site. */
const SAME = 'http://same.invalid';

/** Pages that must never be the place someone is sent back to after signing in. */
const NOT_A_DESTINATION = new Set(['/login', '/signup']);

/**
 * The `next` value from the login link, if it is safe to send someone there: a path on this
 * site only (no other host, no scheme, no `//`), and never back to the login, sign-up or auth routes.
 */
export function safeNext(next: unknown): string | null {
  if (typeof next !== 'string' || next.length === 0 || next.length > 512) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  // reject anything that would parse as a different origin
  let url: URL;
  try {
    url = new URL(next, SAME);
  } catch {
    return null;
  }
  if (url.origin !== SAME) return null;
  const bare = url.pathname.replace(/\/+$/, '') || '/';
  if (NOT_A_DESTINATION.has(bare) || bare === '/api/auth' || bare.startsWith('/api/auth/')) return null;

  // Check what is handed out, not only what came in: resolving dot segments can turn
  // "/.//evil.com" or "/x/%2e%2e//evil.com" into "//evil.com", which a browser reads as another host.
  const out = url.pathname + url.search + url.hash;
  if (out.startsWith('//') || out.startsWith('/\\')) return null;
  try {
    if (new URL(out, SAME).origin !== SAME) return null;
  } catch {
    return null;
  }
  return out;
}
