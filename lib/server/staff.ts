import { and, asc, count, eq, inArray, like, max, ne, or, type SQL } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { activityLog, buses, users } from '@/lib/db/schema';
import { busLabel } from '@/lib/format';
import { STAFF_ROLES, isStaffRole, roleTitle, type StaffRole } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import {
  BAD_EMAIL,
  BAD_PHONE,
  MAX_PASSWORD,
  MIN_PASSWORD,
  duplicateKey,
  hashPassword,
  isEmail,
  nextSessionVersion,
  normalizeEmail,
  normalizePhone,
} from '@/lib/server/users';

/* Staff accounts: the conductors (one per bus), the ticket team and the admins. Only an admin
   makes them, from /admin/staff; customers sign themselves up and agents come later, so neither
   is ever created or changed here. Every function takes the person making the change (for the
   activity log, never with a password in it) and the database last, defaulting to the app's own. */

export type { StaffRole };
export { STAFF_ROLES };

export type StaffField = 'role' | 'name' | 'phone' | 'email' | 'busId' | 'canEditUpi' | 'password' | 'status' | 'form';
export type StaffErrors = Partial<Record<StaffField, string>>;

/**
 * A change that cannot go through, with every field that needs fixing and a message fit to show
 * next to it. The error's own message is the first of them.
 */
export class StaffError extends Error {
  readonly fields: StaffErrors;

  constructor(fields: StaffErrors) {
    super(Object.values(fields)[0] ?? 'That change could not be saved');
    this.name = 'StaffError';
    this.fields = fields;
  }
}

const fail = (field: StaffField, message: string): never => {
  throw new StaffError({ [field]: message });
};

export type StaffMember = {
  id: number;
  role: StaffRole;
  name: string;
  /** As stored by normalizePhone: "9840012345" or "+447700900123". */
  phone: string | null;
  email: string | null;
  busId: number | null;
  busCode: string | null;
  canEditUpi: boolean;
  status: 'active' | 'disabled';
  createdAt: Date;
  /** The latest `sign_in` in the activity log, or null if they never have. */
  lastSignInAt: Date | null;
};

const NO_STAFF = 'No staff account with that id';
const ONE_ADMIN = 'There must be at least one active admin';

/* ---------- reading ---------- */

const staffColumns = {
  id: users.id,
  role: users.role,
  name: users.name,
  phone: users.phone,
  email: users.email,
  busId: users.busId,
  busCode: buses.code,
  canEditUpi: users.canEditUpi,
  status: users.status,
  createdAt: users.createdAt,
};

type StaffRow = { [K in keyof typeof staffColumns]: unknown } & { id: number; name: string };

const asDate = (value: unknown): Date | null => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  // a string from an aggregate: the connection is pinned to UTC
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(String(value)) ? String(value) : `${String(value).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function withLastSignIn(rows: StaffRow[], database: DbOrTx): Promise<StaffMember[]> {
  const ids = rows.map((r) => r.id);
  const seen = new Map<number, Date>();
  if (ids.length > 0) {
    const found = await database
      .select({ userId: activityLog.userId, at: max(activityLog.createdAt) })
      .from(activityLog)
      .where(and(eq(activityLog.action, 'sign_in'), inArray(activityLog.userId, ids)))
      .groupBy(activityLog.userId);
    for (const f of found) {
      const at = asDate(f.at);
      if (f.userId !== null && at) seen.set(f.userId, at);
    }
  }
  return rows.map((r) => ({
    id: r.id,
    role: r.role as StaffRole,
    name: r.name,
    phone: (r.phone as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    busId: (r.busId as number | null) ?? null,
    busCode: (r.busCode as string | null) ?? null,
    canEditUpi: Boolean(r.canEditUpi),
    status: r.status === 'active' ? 'active' : 'disabled',
    createdAt: asDate(r.createdAt) ?? new Date(0),
    lastSignInAt: seen.get(r.id) ?? null,
  }));
}

/** A search typed by a person, safe inside LIKE: % and _ mean themselves. */
const likeText = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * The staff, A to Z by name, optionally of one role and matching a search on name, phone or
 * email ("98400 123" finds 9840012345). Customers and agents are never listed.
 */
export async function listStaff(
  filter: { role?: StaffRole; q?: string },
  database: DbOrTx = appDb,
): Promise<StaffMember[]> {
  const where: SQL[] = [inArray(users.role, [...STAFF_ROLES])];
  if (filter.role && isStaffRole(filter.role)) where.push(eq(users.role, filter.role));

  const q = (filter.q ?? '').trim().slice(0, 100);
  if (q) {
    const matches: SQL[] = [like(users.name, likeText(q)), like(users.email, likeText(q.toLowerCase()))];
    // a number, however it is spaced: look for its digits in the stored phone
    const digits = q.replace(/[\s\-().]/g, '').replace(/^\+91(?=\d)/, '').replace(/^\+/, '');
    if (/^\d{3,}$/.test(digits)) matches.push(like(users.phone, likeText(digits)));
    where.push(or(...matches) as SQL);
  }

  const rows = await database
    .select(staffColumns)
    .from(users)
    .leftJoin(buses, eq(buses.id, users.busId))
    .where(and(...where))
    .orderBy(asc(users.name), asc(users.id));
  return withLastSignIn(rows, database);
}

/** One staff member, or null if there is none with that id (or it is a customer or agent). */
export async function getStaff(id: number, database: DbOrTx = appDb): Promise<StaffMember | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const rows = await database
    .select(staffColumns)
    .from(users)
    .leftJoin(buses, eq(buses.id, users.busId))
    .where(and(eq(users.id, id), inArray(users.role, [...STAFF_ROLES])))
    .limit(1);
  const [member] = await withLastSignIn(rows, database);
  return member ?? null;
}

/** How many admins can sign in: the last one can never be disabled. */
export async function activeAdminCount(database: DbOrTx = appDb): Promise<number> {
  const [row] = await database.select({ n: count() }).from(users).where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
  return Number(row?.n ?? 0);
}

export type BusChoice = { id: number; code: string; name: string; conductor: { id: number; name: string } | null };

/** Every bus, by code, with its active conductor if it has one: what the bus picker offers. */
export async function busChoices(database: DbOrTx = appDb): Promise<BusChoice[]> {
  const [list, conductors] = await Promise.all([
    database.select({ id: buses.id, code: buses.code, name: buses.name }).from(buses).orderBy(asc(buses.code)),
    database
      .select({ id: users.id, name: users.name, busId: users.busId })
      .from(users)
      .where(and(eq(users.role, 'conductor'), eq(users.status, 'active')))
      .orderBy(asc(users.id)),
  ]);
  return list.map((bus) => {
    const c = conductors.find((u) => u.busId === bus.id);
    return { ...bus, conductor: c ? { id: c.id, name: c.name } : null };
  });
}

/* ---------- checking what was typed ---------- */

type DetailsInput = { name?: unknown; phone?: unknown; email?: unknown; busId?: unknown; canEditUpi?: unknown };
type Details = { name: string; phone: string | null; email: string | null; busId: number | null; canEditUpi: boolean };

const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Tidy the details for a role and note every problem in `errors`, in the order the form asks. */
function checkDetails(role: StaffRole, input: DetailsInput, errors: StaffErrors): Details {
  const name = str(input.name).trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Type their name';
  else if (name.length > 191) errors.name = 'Use a shorter name';

  const phoneRaw = str(input.phone).trim();
  const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
  if (phoneRaw && !phone) errors.phone = BAD_PHONE;
  else if (!phoneRaw && role === 'conductor') errors.phone = 'Conductors need a phone number';

  const emailRaw = str(input.email).trim();
  const email = emailRaw ? normalizeEmail(emailRaw) : null;
  if (email && !isEmail(email)) errors.email = BAD_EMAIL;

  if (!phoneRaw && !emailRaw && !errors.phone) errors.phone = 'Add a phone number or an email to sign in with';

  let busId: number | null = null;
  if (role === 'conductor') {
    const n = typeof input.busId === 'string' ? Number(input.busId) : input.busId;
    if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) busId = n;
    else errors.busId = 'Choose the bus they work on';
  }

  return { name, phone, email, busId, canEditUpi: role === 'team' && input.canEditUpi === true };
}

function checkPassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters`;
  if (password.length > MAX_PASSWORD) return `Use ${MAX_PASSWORD} characters or fewer`;
  return null;
}

/** Someone else already signs in with this phone or email: say who, so the admin knows where to look. */
async function checkTaken(details: Details, selfId: number | null, database: DbOrTx): Promise<StaffErrors> {
  const errors: StaffErrors = {};
  const same: SQL[] = [];
  if (details.phone) same.push(eq(users.phone, details.phone));
  if (details.email) same.push(eq(users.email, details.email));
  if (same.length === 0) return errors;

  const others = await database
    .select({ name: users.name, role: users.role, phone: users.phone, email: users.email })
    .from(users)
    .where(selfId === null ? or(...same) : and(or(...same), ne(users.id, selfId)));
  const byPhone = others.find((u) => details.phone && u.phone === details.phone);
  const byEmail = others.find((u) => details.email && u.email === details.email);
  if (byPhone) errors.phone = `That phone number already belongs to ${byPhone.name} (${roleTitle(byPhone.role)})`;
  if (byEmail) errors.email = `That email already belongs to ${byEmail.name} (${roleTitle(byEmail.role)})`;
  return errors;
}

/**
 * A bus has at most one active conductor. Locks the bus row so two admins giving the same bus a
 * conductor at once are taken one after the other, and reads its conductors with a lock too, so
 * the check sees what the other admin committed (REPEATABLE READ would otherwise show this
 * transaction's older snapshot). Every path goes through here: create, update and enable.
 * Returns the problem, or null.
 */
async function checkBus(busId: number, selfId: number | null, database: DbOrTx): Promise<string | null> {
  const [bus] = await database.select({ id: buses.id, code: buses.code }).from(buses).where(eq(buses.id, busId)).for('update');
  if (!bus) return 'That bus is no longer there. Choose another.';
  const conditions = [eq(users.role, 'conductor'), eq(users.status, 'active'), eq(users.busId, busId)];
  if (selfId !== null) conditions.push(ne(users.id, selfId));
  // a locking read: it sees the latest committed rows, not the snapshot an earlier plain read in
  // this transaction fixed, so a conductor another admin added while we waited is never missed
  const [current] = await database.select({ name: users.name }).from(users).where(and(...conditions)).limit(1).for('update');
  return current ? `${busLabel(bus.code)} already has a conductor: ${current.name}` : null;
}

/** Two saves racing for the same phone or email: the unique index has the last word. */
function raceToStaffError(error: unknown): StaffError | null {
  const duplicate = duplicateKey(error);
  if (duplicate === null) return null;
  return duplicate.includes('users_email_unique')
    ? new StaffError({ email: 'That email already has an account' })
    : new StaffError({ phone: 'That phone number already has an account' });
}

/** A staff member's row, locked for the change about to be made. */
async function lockStaff(id: number, database: DbOrTx) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await database
    .select({ id: users.id, role: users.role, name: users.name, status: users.status, busId: users.busId })
    .from(users)
    .where(and(eq(users.id, id), inArray(users.role, [...STAFF_ROLES])))
    .for('update');
  return row ? { ...row, role: row.role as StaffRole } : null;
}

/* ---------- changing ---------- */

export type CreateStaffInput = {
  role: StaffRole;
  name: string;
  phone?: string;
  email?: string;
  password: string;
  busId?: number;
  canEditUpi?: boolean;
};

/**
 * Add a conductor, ticket team member or admin, active from the start. Phones go through
 * normalizePhone and emails are lower-cased, and both must be free. A conductor needs a phone
 * and a bus with no other active conductor. Logs `create_staff`. Returns the new id.
 */
export async function createStaff(input: CreateStaffInput, actorId: number, database: DbOrTx = appDb): Promise<number> {
  const role: unknown = input?.role;
  if (!isStaffRole(role)) fail('role', 'Choose conductor, ticket team or admin');
  const staffRole = role as StaffRole;

  const errors: StaffErrors = {};
  const details = checkDetails(staffRole, input, errors);
  const badPassword = checkPassword(input.password);
  if (badPassword) errors.password = badPassword;
  if (Object.keys(errors).length > 0) throw new StaffError(errors);

  const taken = await checkTaken(details, null, database);
  if (Object.keys(taken).length > 0) throw new StaffError(taken);

  const passwordHash = await hashPassword(input.password);
  try {
    return await database.transaction(async (tx) => {
      if (details.busId !== null) {
        const busProblem = await checkBus(details.busId, null, tx);
        if (busProblem) fail('busId', busProblem);
      }
      const [res] = await tx.insert(users).values({ role: staffRole, status: 'active', passwordHash, ...details });
      const id = Number(res.insertId);
      await logActivity(actorId, 'create_staff', 'user', id, { name: details.name, role: staffRole }, tx);
      return id;
    });
  } catch (error) {
    throw raceToStaffError(error) ?? error;
  }
}

export type UpdateStaffInput = { name: string; phone?: string; email?: string; busId?: number; canEditUpi?: boolean };

/**
 * Change a staff member's name, phone, email, bus (conductors) or "may edit UPI IDs" (ticket
 * team). The role never changes here: someone moving to another role gets a new account.
 * Logs `update_staff` with the names of the fields that changed.
 */
export async function updateStaff(id: number, input: UpdateStaffInput, actorId: number, database: DbOrTx = appDb): Promise<void> {
  try {
    await database.transaction(async (tx) => {
      const current = await lockStaff(id, tx);
      if (!current) fail('form', NO_STAFF);
      const member = current!;

      const errors: StaffErrors = {};
      const details = checkDetails(member.role, input ?? {}, errors);
      if (Object.keys(errors).length > 0) throw new StaffError(errors);
      const taken = await checkTaken(details, member.id, tx);
      if (Object.keys(taken).length > 0) throw new StaffError(taken);
      // only an active conductor holds a bus; a disabled one is checked when switched back on
      if (details.busId !== null && member.status === 'active') {
        const busProblem = await checkBus(details.busId, member.id, tx);
        if (busProblem) fail('busId', busProblem);
      }

      const [before] = await tx
        .select({ name: users.name, phone: users.phone, email: users.email, busId: users.busId, canEditUpi: users.canEditUpi })
        .from(users)
        .where(eq(users.id, member.id));
      const changed = (Object.keys(details) as (keyof Details)[]).filter((k) => {
        const was = k === 'canEditUpi' ? Boolean(before[k]) : (before[k] ?? null);
        return was !== details[k];
      });
      if (changed.length === 0) return;

      await tx.update(users).set(details).where(eq(users.id, member.id));
      await logActivity(actorId, 'update_staff', 'user', member.id, { name: details.name, role: member.role, changed }, tx);
    });
  } catch (error) {
    throw raceToStaffError(error) ?? error;
  }
}

/**
 * Set a new password for a staff member. The old one stops working at once and every session
 * they have ends (the session version goes up). Logs `reset_password`.
 */
export async function resetStaffPassword(id: number, password: string, actorId: number, database: DbOrTx = appDb): Promise<void> {
  const badPassword = checkPassword(password);
  if (badPassword) fail('password', badPassword);
  const passwordHash = await hashPassword(password);

  await database.transaction(async (tx) => {
    const member = await lockStaff(id, tx);
    if (!member) fail('form', NO_STAFF);
    // and every session they have ends: they sign in again with the new password
    await tx.update(users).set({ passwordHash, sessionVersion: nextSessionVersion }).where(eq(users.id, member!.id));
    await logActivity(actorId, 'reset_password', 'user', member!.id, { name: member!.name, role: member!.role }, tx);
  });
}

/**
 * Switch a staff account off or back on. Switched off, they are signed out on their next click
 * (every request reads the account fresh) and cannot sign in; their session version goes up, so
 * those sessions stay ended even after the account is enabled again. Nobody can switch off their own
 * account, the last active admin stays on, and a conductor only comes back on if their bus has
 * no other active conductor. Logs `disable_staff` or `enable_staff`; no change, no entry.
 */
export async function setStaffStatus(
  id: number,
  status: 'active' | 'disabled',
  actorId: number,
  database: DbOrTx = appDb,
): Promise<void> {
  if (status !== 'active' && status !== 'disabled') fail('status', 'Choose active or disabled');

  await database.transaction(async (tx) => {
    const found = await lockStaff(id, tx);
    if (!found) fail('form', NO_STAFF);
    const member = found!;
    if (member.status === status) return;

    if (status === 'disabled') {
      if (member.id === actorId) fail('status', "You can't disable your own account");
      if (member.role === 'admin') {
        const others = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active'), ne(users.id, member.id)))
          .for('update');
        if (others.length === 0) fail('status', ONE_ADMIN);
      }
    } else if (member.role === 'conductor' && member.busId !== null) {
      const busProblem = await checkBus(member.busId, member.id, tx);
      if (busProblem) fail('status', busProblem);
    }

    // disabling also ends their sessions for good: enabling again does not bring them back
    await tx
      .update(users)
      .set(status === 'disabled' ? { status, sessionVersion: nextSessionVersion } : { status })
      .where(eq(users.id, member.id));
    await logActivity(actorId, status === 'disabled' ? 'disable_staff' : 'enable_staff', 'user', member.id, {
      name: member.name,
      role: member.role,
    }, tx);
  });
}
