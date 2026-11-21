'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { BusError, createBusWithLayout, type BusField } from '@/lib/server/buses';
import type { BusType, SeatPattern } from '@/lib/domain/layout';

/* The /admin/buses screens call these straight from the client. Each one checks the person is an
   admin before anything else, lets lib/server/buses check, change and log in one transaction, and
   answers with readable errors instead of throwing, so the form keeps everything that was typed. */

export type BusErrors = Partial<Record<BusField, string>>;
export type BusActionResult = { ok: true; id: number } | { ok: false; errors: BusErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

type Fields = Record<string, unknown>;

/** Whatever the client sent, as an object of fields: a Server Action can be called with anything. */
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 400) : '');

function failed(error: unknown): BusActionResult {
  if (error instanceof BusError) return { ok: false, errors: { [error.field]: error.message } };
  logError('Bus change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** The fleet shows on the buses list, the overview and the staff bus picker. */
function refreshAdmin() {
  revalidatePath('/admin', 'layout');
}

/** Add a bus with the layout its type, pattern and rows make. */
export async function createBusAction(input: unknown): Promise<BusActionResult> {
  const me = await requireRole('admin');
  const f = fields(input);
  try {
    const id = await createBusWithLayout(
      {
        code: text(f.code),
        name: text(f.name),
        registration: text(f.registration),
        makeModel: text(f.makeModel),
        isAc: f.isAc === true,
        // checked by createBusWithLayout against the types and patterns it knows
        busType: text(f.busType) as BusType,
        pattern: text(f.pattern) as SeatPattern,
        rows: typeof f.rows === 'number' ? f.rows : Number.NaN,
        fullBackRow: f.fullBackRow !== false,
        amenities: Array.isArray(f.amenities) ? f.amenities.slice(0, 40).map(text) : [],
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}
