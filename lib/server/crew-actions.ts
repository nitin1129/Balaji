'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { CrewError, createCrew, setCrewStatus, updateCrew, type CrewErrors, type CrewRole } from '@/lib/server/crew';
import {
  CrewDocumentError,
  addCrewDocument,
  addCrewDocumentFile,
  crewDocumentNumber,
  deleteCrewDocument,
  removeCrewDocumentFile,
  removeCrewPhoto,
  setCrewPhoto,
  updateCrewDocument,
  updateCrewProfile,
  type CrewDocumentFile,
  type DocumentErrors,
} from '@/lib/server/crew-documents';
import { UploadError } from '@/lib/server/uploads';
import type { DocumentType } from '@/lib/domain/documents';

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

/* ---------- the crew member's file: personal details, photo, documents ---------- */

export type FileActionResult = { ok: true; id: number } | { ok: false; errors: DocumentErrors };
export type UploadActionResult = { ok: true; file: CrewDocumentFile } | { ok: false; error: string };
export type PhotoActionResult = { ok: true; path: string | null } | { ok: false; error: string };
export type PlainResult = { ok: true } | { ok: false; error: string };

const GONE = 'That document is gone. Reload the page.';

function fileFailed(error: unknown, what: string): { ok: false; errors: DocumentErrors } {
  if (error instanceof CrewDocumentError) return { ok: false, errors: error.fields };
  logError(what, error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** One readable sentence for a one-thing action: a refusal as it is, anything unexpected logged. */
function oneFailed(error: unknown, what: string, fallback: string): { ok: false; error: string } {
  if (error instanceof CrewDocumentError || error instanceof UploadError) return { ok: false, error: error.message };
  logError(what, error);
  return { ok: false, error: fallback };
}

/** Left out stays as it is; anything sent (even blank) replaces it. */
const optionalText = (value: unknown) => (value === undefined ? undefined : text(value));
const longText = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

export async function updateCrewProfileAction(id: unknown, input: unknown): Promise<FileActionResult> {
  const me = await requireRole('admin');
  const crewId = whole(id);
  if (!crewId) return { ok: false, errors: { form: NO_CREW } };
  const f = fields(input);
  try {
    await updateCrewProfile(
      crewId,
      {
        dob: text(f.dob),
        bloodGroup: text(f.bloodGroup),
        joinedOn: text(f.joinedOn),
        address: longText(f.address, 1200),
        emergencyName: text(f.emergencyName),
        emergencyPhone: text(f.emergencyPhone),
        licenceClass: text(f.licenceClass),
        notes: longText(f.notes, 2000),
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id: crewId };
  } catch (error) {
    return fileFailed(error, 'Saving a crew profile failed');
  }
}

/** Put up or replace a photo (FormData: crewId, photo). */
export async function setCrewPhotoAction(form: FormData): Promise<PhotoActionResult> {
  const me = await requireRole('admin');
  const crewId = form instanceof FormData ? whole(form.get('crewId')) : undefined;
  if (!crewId) return { ok: false, error: NO_CREW };
  const file = form.get('photo');
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a photo first' };
  try {
    const saved = await setCrewPhoto(crewId, file, me.id);
    refreshAdmin();
    return { ok: true, path: saved };
  } catch (error) {
    return oneFailed(error, 'Saving a crew photo failed', 'The photo was not saved. Try again.');
  }
}

export async function removeCrewPhotoAction(id: unknown): Promise<PhotoActionResult> {
  const me = await requireRole('admin');
  const crewId = whole(id);
  if (!crewId) return { ok: false, error: NO_CREW };
  try {
    await removeCrewPhoto(crewId, me.id);
    refreshAdmin();
    return { ok: true, path: null };
  } catch (error) {
    return oneFailed(error, 'Removing a crew photo failed', 'The photo was not removed. Try again.');
  }
}

export async function addCrewDocumentAction(crewId: unknown, input: unknown): Promise<FileActionResult> {
  const me = await requireRole('admin');
  const id = whole(crewId);
  if (!id) return { ok: false, errors: { form: NO_CREW } };
  const f = fields(input);
  try {
    const documentId = await addCrewDocument(
      id,
      {
        // the type is checked by addCrewDocument
        type: f.type as DocumentType,
        label: text(f.label),
        number: text(f.number),
        issuedOn: text(f.issuedOn),
        expiresOn: text(f.expiresOn),
        notes: text(f.notes),
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id: documentId };
  } catch (error) {
    return fileFailed(error, 'Adding a crew document failed');
  }
}

export async function updateCrewDocumentAction(documentId: unknown, input: unknown): Promise<FileActionResult> {
  const me = await requireRole('admin');
  const id = whole(documentId);
  if (!id) return { ok: false, errors: { form: GONE } };
  const f = fields(input);
  try {
    await updateCrewDocument(
      id,
      {
        label: optionalText(f.label),
        number: optionalText(f.number),
        issuedOn: optionalText(f.issuedOn),
        expiresOn: optionalText(f.expiresOn),
        notes: optionalText(f.notes),
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, id };
  } catch (error) {
    return fileFailed(error, 'Changing a crew document failed');
  }
}

export async function deleteCrewDocumentAction(documentId: unknown): Promise<PlainResult> {
  const me = await requireRole('admin');
  const id = whole(documentId);
  if (!id) return { ok: false, error: GONE };
  try {
    await deleteCrewDocument(id, me.id);
    refreshAdmin();
    return { ok: true };
  } catch (error) {
    return oneFailed(error, 'Deleting a crew document failed', 'The document was not deleted. Try again.');
  }
}

/** Add one copy to a document (FormData: documentId, file). One request per file keeps each under the size limit. */
export async function addCrewDocumentFileAction(form: FormData): Promise<UploadActionResult> {
  const me = await requireRole('admin');
  const documentId = form instanceof FormData ? whole(form.get('documentId')) : undefined;
  if (!documentId) return { ok: false, error: GONE };
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a file first' };
  try {
    const saved = await addCrewDocumentFile(documentId, file, me.id);
    refreshAdmin();
    return { ok: true, file: saved };
  } catch (error) {
    return oneFailed(error, 'Saving a crew document file failed', 'The file was not saved. Try again.');
  }
}

export async function removeCrewDocumentFileAction(fileId: unknown): Promise<PlainResult> {
  const me = await requireRole('admin');
  const id = whole(fileId);
  if (!id) return { ok: false, error: 'That file is already gone. Reload the page.' };
  try {
    await removeCrewDocumentFile(id, me.id);
    refreshAdmin();
    return { ok: true };
  } catch (error) {
    return oneFailed(error, 'Removing a crew document file failed', 'The file was not removed. Try again.');
  }
}

/** The full number behind a masked Aadhaar, for an admin who pressed Show. The look is logged. */
export async function showCrewDocumentNumberAction(documentId: unknown): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
  const me = await requireRole('admin');
  const id = whole(documentId);
  if (!id) return { ok: false, error: GONE };
  try {
    const number = await crewDocumentNumber(id, me.id);
    if (number === null) return { ok: false, error: GONE };
    return { ok: true, number };
  } catch (error) {
    return oneFailed(error, 'Showing a crew document number failed', 'The number could not be shown. Try again.');
  }
}
