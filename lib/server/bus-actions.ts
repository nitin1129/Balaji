'use server';

import { revalidatePath } from 'next/cache';
import { currentUser, requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import {
  BusError,
  LayoutError,
  addBusPhoto,
  createBusWithLayout,
  deleteBus,
  getBus,
  removeBusPhoto,
  reorderBusPhotos,
  saveLayout,
  updateBus,
  type BusField,
  type BusPhoto,
  type BusSeat,
  type SeatInput,
} from '@/lib/server/buses';
import { UploadError } from '@/lib/server/uploads';
import type { BusType, DeckSizes, SeatPattern } from '@/lib/domain/layout';

/* The /admin/buses screens call these straight from the client. Each one checks the person is an
   admin before anything else, lets lib/server/buses check, change and log in one transaction, and
   answers with readable errors instead of throwing, so the screen keeps everything that was typed.
   The bus page's actions answer "signed out" in words rather than sending the browser to the
   sign-in page, which would throw away an unsaved layout. */

export type BusErrors = Partial<Record<BusField, string>>;
export type BusActionResult = { ok: true; id: number } | { ok: false; errors: BusErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';
const SIGNED_OUT = 'You are signed out. Sign in again in a new tab, then come back and try again here.';

type Fields = Record<string, unknown>;

/** Whatever the client sent, as an object of fields: a Server Action can be called with anything. */
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 400) : '');
const toId = (value: unknown) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
/** true or false as sent; anything else is left for the server functions to refuse. */
const bool = (value: unknown) => (typeof value === 'boolean' ? value : undefined) as boolean;

function failed(error: unknown): BusActionResult {
  if (error instanceof BusError) return { ok: false, errors: { [error.field]: error.message } };
  logError('Bus change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** A refusal that can be shown as it is, or a plain line for anything unexpected (logged without secrets). */
function messageOf(error: unknown, fallback: string): string {
  if (error instanceof BusError || error instanceof UploadError) return error.message;
  logError('Bus change failed', error);
  return fallback;
}

/** The admin, or null when signed out (so the screen can say so and keep its edits). Other roles get the 403 page. */
async function admin() {
  if (!(await currentUser())) return null;
  return requireRole('admin');
}

/** The fleet shows on the buses list, the overview, the staff bus picker and the bus page. */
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
        // must be answered: a missing value is refused, never taken as Non-AC
        isAc: bool(f.isAc),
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

/** Save the details form: name, registration, make and model, AC, amenities, in service. */
export async function updateBusAction(busId: unknown, input: unknown): Promise<BusActionResult> {
  const me = await admin();
  if (!me) return { ok: false, errors: { form: SIGNED_OUT } };
  const id = toId(busId);
  const f = fields(input);
  try {
    await updateBus(
      id,
      {
        name: text(f.name),
        registration: text(f.registration),
        makeModel: text(f.makeModel),
        isAc: bool(f.isAc),
        amenities: Array.isArray(f.amenities) ? f.amenities.slice(0, 40).map(text) : [],
        isActive: bool(f.isActive),
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export type SaveLayoutResult = { ok: true; seats: BusSeat[] } | { ok: false; problems: string[] };

/** Save the layout editor: the seats and the deck sizes it shows. */
export async function saveLayoutAction(busId: unknown, seats: unknown, decks: unknown): Promise<SaveLayoutResult> {
  const me = await admin();
  if (!me) return { ok: false, problems: [SIGNED_OUT] };
  const id = toId(busId);
  try {
    // shapes are checked in saveLayout: decks and kinds whitelisted, sizes held to the largest grid
    await saveLayout(id, { seats: seats as SeatInput[], decks: decks as Partial<DeckSizes> }, me.id);
  } catch (error) {
    if (error instanceof LayoutError) return { ok: false, problems: error.problems };
    return { ok: false, problems: [messageOf(error, SERVER_TROUBLE)] };
  }
  refreshAdmin();
  // saved: if reading it back fails, say so plainly rather than throwing the editor away
  try {
    const bus = await getBus(id);
    if (bus) return { ok: true, seats: bus.seats };
  } catch (error) {
    logError('Reading a saved layout back failed', error);
  }
  return { ok: false, problems: ['The layout was saved, but it could not be read back. Reload the page before changing more.'] };
}

export type PhotoResult = { ok: true; photos: BusPhoto[] } | { ok: false; error: string };

/** The bus's photos as they now are, after a change. */
async function photosOf(busId: number): Promise<PhotoResult> {
  const bus = await getBus(busId);
  return bus ? { ok: true, photos: bus.photos } : { ok: false, error: 'That bus is gone. Go back to the buses list.' };
}

/** Upload one photo (FormData: busId, photo). One request per photo keeps each under the size limit. */
export async function addBusPhotoAction(form: FormData): Promise<PhotoResult> {
  const me = await admin();
  if (!me) return { ok: false, error: SIGNED_OUT };
  const id = toId(form instanceof FormData ? form.get('busId') : null);
  const file = form instanceof FormData ? form.get('photo') : null;
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a photo first' };
  try {
    await addBusPhoto(id, file, me.id);
    refreshAdmin();
    return await photosOf(id);
  } catch (error) {
    return { ok: false, error: messageOf(error, 'The photo was not added. Try again.') };
  }
}

export async function removeBusPhotoAction(photoId: unknown): Promise<PhotoResult> {
  const me = await admin();
  if (!me) return { ok: false, error: SIGNED_OUT };
  try {
    const busId = await removeBusPhoto(toId(photoId), me.id);
    if (busId === null) return { ok: false, error: 'That photo is already gone. Reload the page.' };
    refreshAdmin();
    return await photosOf(busId);
  } catch (error) {
    return { ok: false, error: messageOf(error, 'The photo was not removed. Try again.') };
  }
}

export async function reorderBusPhotosAction(busId: unknown, photoIds: unknown): Promise<PhotoResult> {
  const me = await admin();
  if (!me) return { ok: false, error: SIGNED_OUT };
  const id = toId(busId);
  const ids = Array.isArray(photoIds) ? photoIds.slice(0, 50).map(toId) : [];
  try {
    await reorderBusPhotos(id, ids, me.id);
    refreshAdmin();
    return await photosOf(id);
  } catch (error) {
    return { ok: false, error: messageOf(error, 'The new order was not saved. Try again.') };
  }
}

export type DeleteBusResult = { ok: true; code: string } | { ok: false; error: string };

/** Delete a bus that never ran. The client goes back to the list on success. */
export async function deleteBusAction(busId: unknown): Promise<DeleteBusResult> {
  const me = await admin();
  if (!me) return { ok: false, error: SIGNED_OUT };
  try {
    const code = await deleteBus(toId(busId), me.id);
    refreshAdmin();
    return { ok: true, code };
  } catch (error) {
    return { ok: false, error: messageOf(error, 'The bus was not deleted. Try again.') };
  }
}
