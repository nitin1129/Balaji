'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { CrewError, createCrew, setCrewStatus, updateCrew, type CrewErrors, type CrewRole } from '@/lib/server/crew';

/* The /admin/crew screens call these straight from the client. Each one checks the person is an
   admin before anything else, lets lib/server/crew check and log the change in a transaction, and
   answers with readable errors instead of throwing, so the form keeps what was typed. */

export type CrewActionResult = { ok: true; id: number } | { ok: false; errors: CrewErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';
const NO_CREW = 'No crew member with that id';

type Fields = Record<string, unknown>;

/** Whatever the client sent, as an object of fields: a Server Action can be called with anything. */
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 400) : '');
const whole = (value: unknown) => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

function failed(error: unknown): CrewActionResult {
  if (error instanceof CrewError) return { ok: false, errors: error.fields };
  logError('Crew change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** The crew list, the overview's recent activity and (later) the crew pickers all show them. */
function refreshAdmin() {
  revalidatePath('/admin', 'layout');
}

export async function createCrewAction(input: unknown): Promise<CrewActionResult> {
  const me = await requireRole('admin');
  const f = fields(input);
  try {
    const id = await createCrew(
      // the role is checked by createCrew: only driver or cleaner
      { role: f.role as CrewRole, name: text(f.name), phone: text(f.phone), licenceNo: text(f.licenceNo) },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function updateCrewAction(id: unknown, input: unknown): Promise<CrewActionResult> {
  const me = await requireRole('admin');
  const crewId = whole(id);
  if (!crewId) return { ok: false, errors: { form: NO_CREW } };
  const f = fields(input);
  try {
    await updateCrew(crewId, { name: text(f.name), phone: text(f.phone), licenceNo: text(f.licenceNo) }, me.id);
    refreshAdmin();
    return { ok: true, id: crewId };
  } catch (error) {
    return failed(error);
  }
}

export async function setCrewStatusAction(id: unknown, status: unknown): Promise<CrewActionResult> {
  const me = await requireRole('admin');
  const crewId = whole(id);
  if (!crewId) return { ok: false, errors: { form: NO_CREW } };
  if (status !== 'active' && status !== 'disabled') return { ok: false, errors: { status: 'Choose active or disabled' } };
  try {
    await setCrewStatus(crewId, status, me.id);
    refreshAdmin();
    return { ok: true, id: crewId };
  } catch (error) {
    return failed(error);
  }
}
