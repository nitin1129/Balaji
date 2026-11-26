import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookings, payRequests, upiIds, users } from '@/lib/db/schema';
import { cleanPayee, cleanVpa } from '@/lib/domain/upi';
import type { SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { getSettings } from '@/lib/server/settings';
import { duplicateKey } from '@/lib/server/users';

/* The UPI IDs customers pay into (step 7). The admin does everything; a team member or conductor with
   "may edit UPI IDs" (users.can_edit_upi) may add IDs and edit or switch off unlocked ones, never lock,
   unlock or touch a locked one. An ID is never deleted: it is switched off, so history and reports
   keep it. Rotation hands each new pay request the active ID used least recently, under FOR UPDATE,
   so two Pay presses at once get different IDs. Lock order: upi_ids after the booking row. */

export class UpiError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Not saved');
    this.name = 'UpiError';
  }
}

const fail = (field: string, message: string): never => {
  throw new UpiError({ [field]: message });
};

export const LOCKED_ONLY_ADMIN = 'Only the admin can change a locked UPI ID.';
const NOT_ALLOWED = 'You may not change UPI IDs. Ask the admin for the “may edit UPI IDs” permission.';
const NO_UPI = 'We could not find that UPI ID.';
const DUP_VPA = 'That UPI ID is already in the list.';

export type UpiIdRow = {
  id: number;
  vpa: string;
  payee: string;
  label: string | null;
  isActive: boolean;
  isLocked: boolean;
  sort: number;
  lastUsedAt: Date | null;
  /** Pay requests made on it, ever. */
  requests: number;
  /** Confirmed bookings paid into it. */
  takingsPaise: number;
};

/** Every UPI ID in its order, with how often it was used and what was paid into it. */
export async function listUpiIds(database: DbOrTx = appDb): Promise<UpiIdRow[]> {
  const [rows, reqs, takings] = await Promise.all([
    database.select().from(upiIds).orderBy(asc(upiIds.sort), asc(upiIds.id)),
    database.select({ upiId: payRequests.upiId, n: sql<string>`count(*)` }).from(payRequests).groupBy(payRequests.upiId),
    database
      .select({ upiId: bookings.paidUpiId, total: sql<string>`coalesce(sum(${bookings.totalPaise}), 0)` })
      .from(bookings)
      .where(and(isNotNull(bookings.paidUpiId), inArray(bookings.status, ['confirmed'])))
      .groupBy(bookings.paidUpiId),
  ]);
  const reqBy = new Map(reqs.map((r) => [r.upiId, Number(r.n)]));
  const takeBy = new Map(takings.map((t) => [t.upiId, Number(t.total)]));
  return rows.map((r) => ({
    id: r.id,
    vpa: r.vpa,
    payee: r.payee,
    label: r.label,
    isActive: Boolean(r.isActive),
    isLocked: Boolean(r.isLocked),
    sort: r.sort,
    lastUsedAt: r.lastUsedAt,
    requests: reqBy.get(r.id) ?? 0,
    takingsPaise: takeBy.get(r.id) ?? 0,
  }));
}

/** Admin, or an active team member or conductor with the grant (read fresh: a revoked grant counts at once). */
export async function mayEditUpi(actor: SessionUser | null | undefined, database: DbOrTx = appDb): Promise<boolean> {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  if (actor.role !== 'team' && actor.role !== 'conductor') return false;
  const [u] = await database.select({ can: users.canEditUpi, status: users.status }).from(users).where(eq(users.id, actor.id)).limit(1);
  return Boolean(u?.can) && u?.status === 'active';
}

async function mustEdit(actor: SessionUser, database: DbOrTx): Promise<void> {
  if (!(await mayEditUpi(actor, database))) fail('form', NOT_ALLOWED);
}

/** Add a UPI ID (id absent) or change one. Locked IDs: admin only. Returns its id. */
export async function saveUpiId(input: { id?: number; vpa: string; payee: string; label?: string }, actor: SessionUser, database: DbOrTx = appDb): Promise<number> {
  await mustEdit(actor, database);
  const errors: Record<string, string> = {};
  const v = cleanVpa(input?.vpa);
  if (!v.ok) errors.vpa = v.error;
  const p = cleanPayee(input?.payee);
  if (!p.ok) errors.payee = p.error;
  const label = typeof input?.label === 'string' ? input.label.replace(/\s+/g, ' ').trim().slice(0, 64) || null : null;
  if (Object.keys(errors).length) throw new UpiError(errors);
  const vpa = v.ok ? v.vpa : '';
  const payee = p.ok ? p.payee : '';
  try {
    return await database.transaction(async (tx) => {
      if (input.id) {
        const [row] = await tx.select().from(upiIds).where(eq(upiIds.id, input.id)).for('update');
        if (!row) fail('form', NO_UPI);
        if (row!.isLocked && actor.role !== 'admin') fail('form', LOCKED_ONLY_ADMIN);
        await tx.update(upiIds).set({ vpa, payee, label }).where(eq(upiIds.id, row!.id));
        await logActivity(actor.id, 'edit_upi', 'upi_id', row!.id, { vpa, changedVpa: row!.vpa !== vpa }, tx);
        return row!.id;
      }
      const [{ top }] = await tx.select({ top: sql<string | null>`max(${upiIds.sort})` }).from(upiIds);
      const [res] = await tx.insert(upiIds).values({ vpa, payee, label, sort: Number(top ?? 0) + 1, createdBy: actor.id });
      const newId = Number(res.insertId);
      await logActivity(actor.id, 'add_upi', 'upi_id', newId, { vpa }, tx);
      return newId;
    });
  } catch (error) {
    if (duplicateKey(error) !== null) fail('vpa', DUP_VPA);
    throw error;
  }
}

/** Switch an ID on or off, lock or unlock it. Locking and unlocking, or any change to a locked ID: admin only. */
export async function setUpiFlags(id: number, flags: { isActive?: boolean; isLocked?: boolean }, actor: SessionUser, database: DbOrTx = appDb): Promise<void> {
  await mustEdit(actor, database);
  if (flags.isLocked !== undefined && actor.role !== 'admin') fail('form', LOCKED_ONLY_ADMIN);
  await database.transaction(async (tx) => {
    const [row] = await tx.select().from(upiIds).where(eq(upiIds.id, id)).for('update');
    if (!row) fail('form', NO_UPI);
    if (row!.isLocked && actor.role !== 'admin') fail('form', LOCKED_ONLY_ADMIN);
    const patch: Partial<typeof upiIds.$inferInsert> = {};
    if (typeof flags.isActive === 'boolean' && flags.isActive !== Boolean(row!.isActive)) patch.isActive = flags.isActive;
    if (typeof flags.isLocked === 'boolean' && flags.isLocked !== Boolean(row!.isLocked)) patch.isLocked = flags.isLocked;
    if (Object.keys(patch).length === 0) return;
    await tx.update(upiIds).set(patch).where(eq(upiIds.id, row!.id));
    if (patch.isLocked !== undefined) await logActivity(actor.id, patch.isLocked ? 'lock_upi' : 'unlock_upi', 'upi_id', row!.id, { vpa: row!.vpa }, tx);
    if (patch.isActive !== undefined) await logActivity(actor.id, patch.isActive ? 'switch_on_upi' : 'switch_off_upi', 'upi_id', row!.id, { vpa: row!.vpa }, tx);
  });
}

/** Move an ID one place up or down the list (the order rotation-off uses). Locked IDs: admin only. */
export async function moveUpiId(id: number, direction: 'up' | 'down', actor: SessionUser, database: DbOrTx = appDb): Promise<void> {
  await mustEdit(actor, database);
  await database.transaction(async (tx) => {
    const rows = await tx.select({ id: upiIds.id, sort: upiIds.sort, isLocked: upiIds.isLocked }).from(upiIds).orderBy(asc(upiIds.sort), asc(upiIds.id)).for('update');
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) fail('form', NO_UPI);
    const j = direction === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= rows.length) return;
    if ((rows[i].isLocked || rows[j].isLocked) && actor.role !== 'admin') fail('form', LOCKED_ONLY_ADMIN);
    // renumber the whole list so equal sorts never leave the order to chance
    const order = rows.map((r) => r.id);
    [order[i], order[j]] = [order[j], order[i]];
    for (let k = 0; k < order.length; k++) await tx.update(upiIds).set({ sort: k + 1 }).where(eq(upiIds.id, order[k]));
  });
}

/** Give or take back "may edit UPI IDs" for a team member or conductor. Admin only. */
export async function setUpiGrant(userId: number, on: boolean, actor: SessionUser, database: DbOrTx = appDb): Promise<void> {
  if (actor?.role !== 'admin') fail('form', 'Only the admin can say who may edit UPI IDs.');
  const [u] = await database.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u || (u.role !== 'team' && u.role !== 'conductor')) fail('form', 'Only ticket team members and conductors can be given this.');
  await database.update(users).set({ canEditUpi: on }).where(eq(users.id, userId));
  await logActivity(actor.id, on ? 'grant_upi' : 'revoke_upi', 'user', userId, null, database);
}

export type UpiEditor = { id: number; name: string; role: 'team' | 'conductor'; canEditUpi: boolean };

/** Active team members and conductors, for the "who may edit" list. */
export async function upiEditors(database: DbOrTx = appDb): Promise<UpiEditor[]> {
  const rows = await database
    .select({ id: users.id, name: users.name, role: users.role, canEditUpi: users.canEditUpi })
    .from(users)
    .where(and(inArray(users.role, ['team', 'conductor']), eq(users.status, 'active')))
    .orderBy(asc(users.role), asc(users.name));
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role as 'team' | 'conductor', canEditUpi: Boolean(r.canEditUpi) }));
}

/**
 * The UPI ID for the next pay request, inside the caller's transaction (after the booking row):
 * rotation on, the active ID used least recently (never used first, then by id); off, the first
 * active ID in the list. Stamps last_used_at. Null when no ID is active.
 */
export async function nextUpiId(tx: DbOrTx, now: Date): Promise<{ id: number; vpa: string; payee: string } | null> {
  const { upiRotation } = await getSettings(tx);
  const order = upiRotation
    ? [sql`${upiIds.lastUsedAt} is not null`, asc(upiIds.lastUsedAt), asc(upiIds.id)]
    : [asc(upiIds.sort), asc(upiIds.id)];
  const [row] = await tx
    .select({ id: upiIds.id, vpa: upiIds.vpa, payee: upiIds.payee })
    .from(upiIds)
    .where(eq(upiIds.isActive, true))
    .orderBy(...order)
    .limit(1)
    .for('update');
  if (!row) return null;
  await tx.update(upiIds).set({ lastUsedAt: now }).where(eq(upiIds.id, row.id));
  return row;
}
