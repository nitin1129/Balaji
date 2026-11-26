import bcrypt from 'bcryptjs';
import { and, eq, or, sql } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { type SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { BAD_EMAIL, BAD_PHONE, isEmail, normalizePhone } from '@/lib/domain/contact';

// the phone and email rules live in lib/domain/contact (pure, so the staff forms check on blur by the same rules)
export { BAD_EMAIL, BAD_PHONE, isEmail, normalizePhone };

export type { SessionUser };

/** Who just signed in, with the session version their sign-in is valid for. */
export type SignedInUser = SessionUser & { sessionVersion: number };

/* Every function here takes the database last, defaulting to the app's own, so the tests can
   pass the test database and callers can pass a transaction. */

const COST = 10;

/** The shortest password anyone may set. */
export const MIN_PASSWORD = 10;
/** The longest accepted: bcrypt only reads the first 72 bytes, and nobody types more than this. */
export const MAX_PASSWORD = 200;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, COST);
}

/** Emails are kept lower-case and trimmed, so the same address always matches. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// compared against when no account matches, so a wrong email takes as long as a wrong password
const NO_ACCOUNT_HASH = bcrypt.hashSync('no account has this password', COST);

/**
 * Check a sign-in on /login: email or phone, and password. Any role gets through, as long as
 * the account is active and has a password. Returns null for every kind of failure alike, and
 * always runs one bcrypt compare, so a wrong email takes as long as a wrong password.
 */
export async function verifyLogin(
  idOrPhone: string,
  password: string,
  database: DbOrTx = appDb,
): Promise<SignedInUser | null> {
  if (typeof idOrPhone !== 'string' || typeof password !== 'string') return null;
  const id = idOrPhone.trim();
  if (!id || !password) return null;

  const phone = id.includes('@') ? null : normalizePhone(id);
  const match = id.includes('@') ? eq(users.email, normalizeEmail(id)) : phone ? eq(users.phone, phone) : null;
  // not an email and not a phone number: no account can match, but still spend the bcrypt time below
  const [row] = match
    ? await database
        .select({
          id: users.id,
          role: users.role,
          name: users.name,
          busId: users.busId,
          passwordHash: users.passwordHash,
          sessionVersion: users.sessionVersion,
        })
        .from(users)
        .where(and(match, eq(users.status, 'active')))
        .limit(1)
    : [];

  const ok = await bcrypt.compare(password, row?.passwordHash ?? NO_ACCOUNT_HASH);
  if (!row || !row.passwordHash || !ok) return null;
  return { id: row.id, role: row.role, name: row.name, busId: row.busId ?? null, sessionVersion: Number(row.sessionVersion ?? 0) };
}

/**
 * Why an agent with the right password cannot sign in: still waiting for approval, or switched off.
 * Only after a correct password, so a wrong one never tells anything; null for everything else
 * (any other role, an active account, a wrong password, no such account).
 */
export async function loginBlock(
  identifier: string,
  password: string,
  database: DbOrTx = appDb,
): Promise<{ kind: 'pending' | 'disabled'; phone: string } | null> {
  if (typeof identifier !== 'string' || typeof password !== 'string' || !password) return null;
  const id = identifier.trim();
  const phone = id.includes('@') ? null : normalizePhone(id);
  const match = id.includes('@') ? eq(users.email, normalizeEmail(id)) : phone ? eq(users.phone, phone) : null;
  if (!match) return null;
  const [row] = await database
    .select({ status: users.status, phone: users.phone, passwordHash: users.passwordHash })
    .from(users)
    .where(and(match, eq(users.role, 'agent')))
    .limit(1);
  if (!row || row.status === 'active' || !row.passwordHash) return null;
  if (!(await bcrypt.compare(password, row.passwordHash))) return null;
  return { kind: row.status === 'pending' ? 'pending' : 'disabled', phone: row.phone ?? '' };
}

/**
 * The person behind a session, read fresh: null if the account has since been disabled or
 * deleted. The role comes from the database, not the cookie, so a role change or switching an
 * account off takes effect on the next request.
 */
export async function getActiveUser(id: number, database: DbOrTx = appDb): Promise<SessionUser | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await database
    .select({ id: users.id, role: users.role, name: users.name, busId: users.busId })
    .from(users)
    .where(and(eq(users.id, id), eq(users.status, 'active')))
    .limit(1);
  return row ? { ...row, busId: row.busId ?? null } : null;
}

/**
 * The person behind a session, as getActiveUser, but only if the session was signed in under the
 * account's current session version. A password reset or disabling the account raises it, so
 * every session from before is turned away and the person is signed out everywhere.
 * Sessions from before versions existed carry none and count as 0, the column's starting value.
 */
export async function getSessionUser(id: number, sessionVersion: number, database: DbOrTx = appDb): Promise<SessionUser | null> {
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(sessionVersion)) return null;
  const [row] = await database
    .select({ id: users.id, role: users.role, name: users.name, busId: users.busId })
    .from(users)
    .where(and(eq(users.id, id), eq(users.status, 'active'), eq(users.sessionVersion, sessionVersion)))
    .limit(1);
  return row ? { ...row, busId: row.busId ?? null } : null;
}

/** What /account shows a customer about themselves. */
export type CustomerProfile = { name: string; phone: string | null; email: string | null };

/**
 * A customer's own details for /account: name, phone (as stored) and email. Null for any other
 * role, a disabled account, or an id that matches nobody, so the page never shows staff details.
 */
export async function getCustomerProfile(id: number, database: DbOrTx = appDb): Promise<CustomerProfile | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await database
    .select({ name: users.name, phone: users.phone, email: users.email })
    .from(users)
    .where(and(eq(users.id, id), eq(users.role, 'customer'), eq(users.status, 'active')))
    .limit(1);
  return row ? { name: row.name, phone: row.phone ?? null, email: row.email ?? null } : null;
}

/** Raise an account's session version: every session signed in before now stops working. */
export const nextSessionVersion = sql`${users.sessionVersion} + 1`;

export type SignupField = 'name' | 'phone' | 'email' | 'password';

/** A sign-up that cannot go through, with a message fit to show next to the field it is about. */
export class SignupError extends Error {
  constructor(
    readonly field: SignupField,
    message: string,
  ) {
    super(message);
    this.name = 'SignupError';
  }
}

const DUPLICATE_PHONE = 'That phone number already has an account';
const DUPLICATE_EMAIL = 'That email already has an account';

/** MySQL's duplicate-key error, as mysql2 gives it or as Drizzle wraps it: its message, or null. */
export function duplicateKey(error: unknown): string | null {
  for (let e: unknown = error, depth = 0; e && depth < 3; e = (e as { cause?: unknown }).cause, depth++) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === 'ER_DUP_ENTRY') return typeof message === 'string' ? message : '';
  }
  return null;
}

/**
 * A customer signs themselves up on /signup. The phone is stored through normalizePhone and
 * the email lower-cased and trimmed, so "+91 98400 12345" and "09840012345" are the same person.
 * Creates an active customer (never any other role), logs `sign_up`, and returns the new id.
 * Throws SignupError, with the field it is about, for anything the person can fix.
 */
export async function signUpCustomer(
  input: { name: string; phone: string; email: string; password: string },
  database: DbOrTx = appDb,
): Promise<number> {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  const phone = normalizePhone(String(input.phone ?? ''));
  const email = normalizeEmail(String(input.email ?? ''));
  const password = typeof input.password === 'string' ? input.password : '';

  if (!name) throw new SignupError('name', 'Type your name');
  if (name.length > 191) throw new SignupError('name', 'Use a shorter name');
  if (!phone) throw new SignupError('phone', BAD_PHONE);
  if (!isEmail(email)) throw new SignupError('email', BAD_EMAIL);
  if (password.length < MIN_PASSWORD) throw new SignupError('password', `Use at least ${MIN_PASSWORD} characters`);
  if (password.length > MAX_PASSWORD) throw new SignupError('password', `Use ${MAX_PASSWORD} characters or fewer`);

  const taken = await database
    .select({ phone: users.phone, email: users.email })
    .from(users)
    .where(or(eq(users.phone, phone), eq(users.email, email)));
  if (taken.some((row) => row.phone === phone)) throw new SignupError('phone', DUPLICATE_PHONE);
  if (taken.some((row) => row.email === email)) throw new SignupError('email', DUPLICATE_EMAIL);

  const passwordHash = await hashPassword(password);
  try {
    return await database.transaction(async (tx) => {
      const [res] = await tx.insert(users).values({ role: 'customer', status: 'active', name, phone, email, passwordHash });
      const id = Number(res.insertId);
      await logActivity(id, 'sign_up', 'user', id, undefined, tx);
      return id;
    });
  } catch (error) {
    // two sign-ups racing for the same phone or email: the unique index has the last word
    const duplicate = duplicateKey(error);
    if (duplicate !== null) {
      if (duplicate.includes('users_email_unique')) throw new SignupError('email', DUPLICATE_EMAIL);
      throw new SignupError('phone', DUPLICATE_PHONE);
    }
    throw error;
  }
}

/**
 * Create an admin, or if one with this email exists, set the new password and switch the
 * account back on. Refuses to promote someone who holds another role.
 */
export async function upsertAdmin(
  input: { email: string; password: string; name: string },
  database: DbOrTx = appDb,
): Promise<{ id: number; created: boolean }> {
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  const passwordHash = await hashPassword(input.password);

  const [existing] = await database
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error(`${email} already belongs to a ${existing.role} account; not changing it into an admin.`);
    }
    await database
      .update(users)
      // a new password signs the old sessions out, as a reset from the staff screens does
      .set({ passwordHash, status: 'active', sessionVersion: nextSessionVersion, ...(name ? { name } : {}) })
      .where(eq(users.id, existing.id));
    return { id: existing.id, created: false };
  }

  const [res] = await database.insert(users).values({ role: 'admin', name: name || email, email, passwordHash, status: 'active' });
  return { id: Number(res.insertId), created: true };
}
