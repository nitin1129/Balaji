import { and, asc, eq, like, ne, or, type SQL } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { crew } from '@/lib/db/schema';
import { logActivity } from '@/lib/server/activity';
import { BAD_PHONE, duplicateKey, normalizePhone } from '@/lib/server/users';

/* Drivers and cleaners. They never sign in, so they are not staff accounts: just a name, a mobile
   number and, for drivers, a licence number, kept so they can be put on schedules and trips. Only an
   admin changes them, from /admin/crew. Every function takes the person making the change (for the
   activity log) and the database last, defaulting to the app's own. */

export const CREW_ROLES = ['driver', 'cleaner'] as const;
export type CrewRole = (typeof CREW_ROLES)[number];
export type CrewStatus = 'active' | 'disabled';

export const isCrewRole = (role: unknown): role is CrewRole =>
  typeof role === 'string' && (CREW_ROLES as readonly string[]).includes(role);

/** "Driver", "Cleaner": for badges and messages. */
export const crewRoleTitle = (role: CrewRole) => (role === 'driver' ? 'Driver' : 'Cleaner');

export type CrewField = 'role' | 'name' | 'phone' | 'licenceNo' | 'status' | 'form';
export type CrewErrors = Partial<Record<CrewField, string>>;

/** A change that cannot go through, with every field that needs fixing. The message is the first of them. */
export class CrewError extends Error {
  readonly fields: CrewErrors;

  constructor(fields: CrewErrors) {
    super(Object.values(fields)[0] ?? 'That change could not be saved');
    this.name = 'CrewError';
    this.fields = fields;
  }
}

const fail = (field: CrewField, message: string): never => {
  throw new CrewError({ [field]: message });
};

export type CrewMember = {
  id: number;
  role: CrewRole;
  name: string;
  /** As stored by normalizePhone: "9840012345" or "+447700900123". */
  phone: string;
  licenceNo: string | null;
  status: CrewStatus;
  createdAt: Date;
} & CrewProfile;

/** The rest of their file, all optional (lib/server/crew-documents.ts keeps it). Dates are "YYYY-MM-DD". */
export type CrewProfile = {
  /** Relative to UPLOAD_DIR, under private/crew/: shown through /admin/files only. */
  photoPath: string | null;
  dob: string | null;
  bloodGroup: string | null;
  joinedOn: string | null;
  address: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
  licenceClass: string | null;
  notes: string | null;
};

const NO_CREW = 'No crew member with that id';

const columns = {
  id: crew.id,
  role: crew.role,
  name: crew.name,
  phone: crew.phone,
  licenceNo: crew.licenceNo,
  status: crew.status,
  createdAt: crew.createdAt,
  photoPath: crew.photoPath,
  dob: crew.dob,
  bloodGroup: crew.bloodGroup,
  joinedOn: crew.joinedOn,
  address: crew.address,
  emergencyName: crew.emergencyName,
  emergencyPhone: crew.emergencyPhone,
  licenceClass: crew.licenceClass,
  notes: crew.notes,
};

/* ---------- reading ---------- */

/** A search typed by a person, safe inside LIKE: % and _ mean themselves. */
const likeText = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Drivers and cleaners, A to Z by name, optionally of one role or status and matching a search on
 * name or phone ("98400 123" finds 9840012345).
 */
export async function listCrew(
  filter: { role?: CrewRole; q?: string; status?: CrewStatus },
  database: DbOrTx = appDb,
): Promise<CrewMember[]> {
  const where: SQL[] = [];
  if (filter.role && isCrewRole(filter.role)) where.push(eq(crew.role, filter.role));
  if (filter.status === 'active' || filter.status === 'disabled') where.push(eq(crew.status, filter.status));

  const q = (filter.q ?? '').trim().slice(0, 100);
  if (q) {
    const matches: SQL[] = [like(crew.name, likeText(q))];
    // a number, however it is spaced: look for its digits in the stored phone
    const digits = q.replace(/[\s\-().]/g, '').replace(/^\+91(?=\d)/, '').replace(/^\+/, '');
    if (/^\d{3,}$/.test(digits)) matches.push(like(crew.phone, likeText(digits)));
    where.push(or(...matches) as SQL);
  }

  const rows = await database
    .select(columns)
    .from(crew)
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(crew.name), asc(crew.id));
  return rows as CrewMember[];
}

/** One driver or cleaner, or null if there is none with that id. */
export async function getCrew(id: number, database: DbOrTx = appDb): Promise<CrewMember | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await database.select(columns).from(crew).where(eq(crew.id, id)).limit(1);
  return (row as CrewMember | undefined) ?? null;
}

/* ---------- checking what was typed ---------- */

type DetailsInput = { name?: unknown; phone?: unknown; licenceNo?: unknown };
type Details = { name: string; phone: string; licenceNo: string | null };

const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Tidy the details for a role and note every problem, in the order the form asks. */
function checkDetails(role: CrewRole, input: DetailsInput): Details {
  const errors: CrewErrors = {};
  const name = str(input.name).trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Type their name';
  else if (name.length > 191) errors.name = 'Use a shorter name';

  const phone = normalizePhone(str(input.phone).trim());
  if (!phone) errors.phone = BAD_PHONE;

  // licence numbers are written in capitals, with single spaces
  const licence = role === 'driver' ? str(input.licenceNo).trim().replace(/\s+/g, ' ').toUpperCase() : '';
  if (licence.length > 32) errors.licenceNo = 'Keep the licence number to 32 characters';

  if (Object.keys(errors).length > 0) throw new CrewError(errors);
  return { name, phone: phone!, licenceNo: licence || null };
}

const takenMessage = (name: string, role: CrewRole) => `That phone number already belongs to ${name} (${crewRoleTitle(role)})`;

/** Another driver (or cleaner) already has this phone: say who, so the admin knows where to look. */
async function checkTaken(role: CrewRole, phone: string, selfId: number | null, database: DbOrTx): Promise<void> {
  const same = and(eq(crew.role, role), eq(crew.phone, phone), selfId === null ? undefined : ne(crew.id, selfId));
  const [other] = await database.select({ name: crew.name }).from(crew).where(same).limit(1);
  if (other) fail('phone', takenMessage(other.name, role));
}

/** Two saves racing for the same phone: the unique key has the last word. */
function raceToCrewError(error: unknown): CrewError | null {
  return duplicateKey(error) === null ? null : new CrewError({ phone: 'That phone number is already in the crew list' });
}

async function lockCrew(id: number, database: DbOrTx) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await database
    .select({ id: crew.id, role: crew.role, name: crew.name, phone: crew.phone, licenceNo: crew.licenceNo, status: crew.status })
    .from(crew)
    .where(eq(crew.id, id))
    .for('update');
  return row ?? null;
}

/* ---------- changing ---------- */

export type CreateCrewInput = { role: CrewRole; name: string; phone: string; licenceNo?: string };

/**
 * Add a driver or a cleaner, active from the start. The phone goes through normalizePhone and must
 * be free among that role (the same person may be both a driver and a cleaner). Logs `create_crew`.
 * Returns the new id.
 */
export async function createCrew(input: CreateCrewInput, actorId: number, database: DbOrTx = appDb): Promise<number> {
  const role: unknown = input?.role;
  if (!isCrewRole(role)) fail('role', 'Choose driver or cleaner');
  const crewRole = role as CrewRole;
  const details = checkDetails(crewRole, input);
  try {
    return await database.transaction(async (tx) => {
      await checkTaken(crewRole, details.phone, null, tx);
      const [res] = await tx.insert(crew).values({ role: crewRole, status: 'active', ...details });
      const id = Number(res.insertId);
      await logActivity(actorId, 'create_crew', 'crew', id, { name: details.name, role: crewRole }, tx);
      return id;
    });
  } catch (error) {
    throw raceToCrewError(error) ?? error;
  }
}

export type UpdateCrewInput = { name: string; phone: string; licenceNo?: string };

/**
 * Change a driver's or cleaner's name, phone or licence number. The role stays: someone who switches
 * is added again in the other role. Logs `update_crew` with the fields that changed; no change, no entry.
 */
export async function updateCrew(id: number, input: UpdateCrewInput, actorId: number, database: DbOrTx = appDb): Promise<void> {
  try {
    await database.transaction(async (tx) => {
      const current = await lockCrew(id, tx);
      if (!current) fail('form', NO_CREW);
      const member = current!;
      const details = checkDetails(member.role, input ?? {});
      await checkTaken(member.role, details.phone, member.id, tx);

      const changed = (Object.keys(details) as (keyof Details)[]).filter((k) => (member[k] ?? null) !== details[k]);
      if (changed.length === 0) return;
      await tx.update(crew).set(details).where(eq(crew.id, member.id));
      await logActivity(actorId, 'update_crew', 'crew', member.id, { name: details.name, role: member.role, changed }, tx);
    });
  } catch (error) {
    throw raceToCrewError(error) ?? error;
  }
}

/**
 * Switch a driver or cleaner off (they have left) or back on. Switched off, they are no longer offered
 * for new schedules and trips; the trips they already worked keep them. Logs `disable_crew` or
 * `enable_crew`; no change, no entry.
 */
export async function setCrewStatus(id: number, status: CrewStatus, actorId: number, database: DbOrTx = appDb): Promise<void> {
  if (status !== 'active' && status !== 'disabled') fail('status', 'Choose active or disabled');
  await database.transaction(async (tx) => {
    const member = await lockCrew(id, tx);
    if (!member) fail('form', NO_CREW);
    if (member!.status === status) return;
    await tx.update(crew).set({ status }).where(eq(crew.id, member!.id));
    await logActivity(actorId, status === 'disabled' ? 'disable_crew' : 'enable_crew', 'crew', member!.id, {
      name: member!.name,
      role: member!.role,
    }, tx);
  });
}
