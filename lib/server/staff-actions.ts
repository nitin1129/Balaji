'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import {
  StaffError,
  createStaff,
  resetStaffPassword,
  setStaffStatus,
  updateStaff,
  type StaffErrors,
  type StaffRole,
} from '@/lib/server/staff';

/* The /admin/staff screens call these straight from the client. Each one checks the person is
   an admin before anything else, lets lib/server/staff check and log the change (never with a
   password), and answers with readable errors instead of throwing, so the form keeps what was
   typed and shows each message next to its field. */

export type StaffActionResult = { ok: true; id: number } | { ok: false; errors: StaffErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

type Fields = Record<string, unknown>;

/** Whatever the client sent, as an object of fields: a Server Action can be called with anything. */
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 400) : '');
const whole = (value: unknown) => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

function failed(error: unknown): StaffActionResult {
  if (error instanceof StaffError) return { ok: false, errors: error.fields };
  logError('Staff change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** Every admin page shows staff somewhere (the list, the overview figure, recent activity). */
function refreshAdmin() {
  revalidatePath('/admin', 'layout');
}

export async function createStaffAction(input: unknown): Promise<StaffActionResult> {
  const me = await requireRole('admin');
  const f = fields(input);
  try {
    const id = await createStaff(
      {
        role: f.role as StaffRole, // checked by createStaff: customers and agents are refused
        name: text(f.name),
        phone: text(f.phone),
        email: text(f.email),
        password: text(f.password),
        busId: whole(f.busId),
        canEditUpi: f.canEditUpi === true,
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function updateStaffAction(id: unknown, input: unknown): Promise<StaffActionResult> {
  const me = await requireRole('admin');
  const staffId = whole(id);
  if (!staffId) return { ok: false, errors: { form: 'No staff account with that id' } };
  const f = fields(input);
  try {
    await updateStaff(
      staffId,
      { name: text(f.name), phone: text(f.phone), email: text(f.email), busId: whole(f.busId), canEditUpi: f.canEditUpi === true },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id: staffId };
  } catch (error) {
    return failed(error);
  }
}

export async function resetStaffPasswordAction(id: unknown, password: unknown): Promise<StaffActionResult> {
  const me = await requireRole('admin');
  const staffId = whole(id);
  if (!staffId) return { ok: false, errors: { form: 'No staff account with that id' } };
  try {
    await resetStaffPassword(staffId, text(password), me.id);
    // your own reset ended your own session: re-rendering now would send you to /login before
    // you could copy the new password, so leave the page as it is
    if (staffId !== me.id) refreshAdmin();
    return { ok: true, id: staffId };
  } catch (error) {
    return failed(error);
  }
}

export async function setStaffStatusAction(id: unknown, status: unknown): Promise<StaffActionResult> {
  const me = await requireRole('admin');
  const staffId = whole(id);
  if (!staffId) return { ok: false, errors: { form: 'No staff account with that id' } };
  if (status !== 'active' && status !== 'disabled') return { ok: false, errors: { status: 'Choose active or disabled' } };
  try {
    await setStaffStatus(staffId, status, me.id);
    refreshAdmin();
    return { ok: true, id: staffId };
  } catch (error) {
    return failed(error);
  }
}
