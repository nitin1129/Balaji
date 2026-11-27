import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { db as appDb, type Db, type DbOrTx } from '@/lib/db/client';
import { crew, crewDocumentFiles, crewDocuments } from '@/lib/db/schema';
import {
  DOCUMENT_TYPES,
  DRIVER_ONLY,
  MAX_DOCUMENT_FILES,
  SOON_DAYS,
  addDays,
  documentStatus,
  documentTitle,
  formatDateKey,
  isDateKey,
  isDocumentType,
  maskAadhaar,
  worstStatus,
  type DocumentType,
  type ExpiryStatus,
} from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { listCrew, type CrewMember, type CrewRole, type CrewStatus } from '@/lib/server/crew';
import { MIME, deleteUpload, saveCrewFile, uploadTarget } from '@/lib/server/uploads';
import { BAD_PHONE, normalizePhone } from '@/lib/server/users';

/* A driver's or cleaner's file: their personal details, their photo and copies of their paperwork
   (licence, badge, Aadhaar, police verification, medical, address proof), with expiry dates.
   These are sensitive: the files live under UPLOAD_DIR/private/crew/ and only reach an admin
   through /admin/files (serveCrewFile below); an Aadhaar number is only ever shown masked unless an
   admin asks to see it, which is logged. The activity log names the kind of document and the
   person, never a document's number. Every change takes the person making it (for the log) and the
   database last, defaulting to the app's own. */

export type DocumentField =
  | 'dob'
  | 'bloodGroup'
  | 'joinedOn'
  | 'address'
  | 'emergencyName'
  | 'emergencyPhone'
  | 'licenceClass'
  | 'notes'
  | 'type'
  | 'label'
  | 'number'
  | 'issuedOn'
  | 'expiresOn'
  | 'file'
  | 'form';
export type DocumentErrors = Partial<Record<DocumentField, string>>;

/** A change to a crew file that cannot go through, with every field that needs fixing. */
export class CrewDocumentError extends Error {
  readonly fields: DocumentErrors;

  constructor(fields: DocumentErrors) {
    super(Object.values(fields)[0] ?? 'That change could not be saved');
    this.name = 'CrewDocumentError';
    this.fields = fields;
  }
}

const fail = (field: DocumentField, message: string): never => {
  throw new CrewDocumentError({ [field]: message });
};

const NO_CREW = 'No crew member with that id';
const NO_DOCUMENT = 'That document is gone. Reload the page.';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const oneLine = (value: unknown) => str(value).trim().replace(/\s+/g, ' ');
const today = () => istDateKey(new Date());

/** A date field: blank is no date, anything else must be a real day. */
function dateField(value: unknown, field: DocumentField, errors: DocumentErrors): string | null {
  const text = str(value).trim();
  if (!text) return null;
  if (!isDateKey(text)) {
    errors[field] = 'Pick a real date';
    return null;
  }
  return text;
}

async function lockCrew(id: number, database: DbOrTx) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [row] = await database
    .select({ id: crew.id, role: crew.role, name: crew.name, photoPath: crew.photoPath })
    .from(crew)
    .where(eq(crew.id, id))
    .for('update');
  return row ?? null;
}

/* ---------- personal details ---------- */

export type CrewProfileInput = {
  dob?: string;
  bloodGroup?: string;
  joinedOn?: string;
  address?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  licenceClass?: string;
  notes?: string;
};

type Profile = {
  dob: string | null;
  bloodGroup: string | null;
  joinedOn: string | null;
  address: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
  licenceClass: string | null;
  notes: string | null;
};

function checkProfile(role: CrewRole, input: CrewProfileInput, now: string): Profile {
  const errors: DocumentErrors = {};

  const dob = dateField(input.dob, 'dob', errors);
  if (dob && (dob > now || dob < '1900-01-01')) errors.dob = 'Check the date of birth';
  const blood = str(input.bloodGroup).replace(/\s+/g, '').toUpperCase();
  if (blood && !(BLOOD_GROUPS as readonly string[]).includes(blood)) errors.bloodGroup = 'Choose a blood group from the list';
  const joinedOn = dateField(input.joinedOn, 'joinedOn', errors);
  if (joinedOn && joinedOn > now) errors.joinedOn = 'The date joined can’t be in the future';

  // each line tidied, blank lines dropped
  const address = str(input.address)
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('\n');
  if (address.length > 500) errors.address = 'Keep the address to 500 characters';

  const emergencyName = oneLine(input.emergencyName);
  if (emergencyName.length > 191) errors.emergencyName = 'Use a shorter name';
  const phoneText = str(input.emergencyPhone).trim();
  const emergencyPhone = phoneText ? normalizePhone(phoneText) : null;
  if (phoneText && !emergencyPhone) errors.emergencyPhone = BAD_PHONE;

  const licenceClass = role === 'driver' ? oneLine(input.licenceClass).toUpperCase() : '';
  if (licenceClass.length > 64) errors.licenceClass = 'Keep the licence class to 64 characters';
  const notes = str(input.notes).trim();
  if (notes.length > 1000) errors.notes = 'Keep the notes to 1,000 characters';

  if (Object.keys(errors).length > 0) throw new CrewDocumentError(errors);
  return {
    dob,
    bloodGroup: blood || null,
    joinedOn,
    address: address || null,
    emergencyName: emergencyName || null,
    emergencyPhone,
    licenceClass: licenceClass || null,
    notes: notes || null,
  };
}

/**
 * Save a driver's or cleaner's personal details: date of birth, blood group, date joined, address,
 * emergency contact, licence class (drivers) and notes. Every field is optional; blank clears it.
 * Logs `update_crew_profile` with the fields that changed; no change, no entry.
 */
export async function updateCrewProfile(crewId: number, input: CrewProfileInput, actorId: number, database: DbOrTx = appDb): Promise<void> {
  await database.transaction(async (tx) => {
    const member = await lockCrew(crewId, tx);
    if (!member) fail('form', NO_CREW);
    const next = checkProfile(member!.role, input ?? {}, today());
    const [current] = await tx
      .select({
        dob: crew.dob,
        bloodGroup: crew.bloodGroup,
        joinedOn: crew.joinedOn,
        address: crew.address,
        emergencyName: crew.emergencyName,
        emergencyPhone: crew.emergencyPhone,
        licenceClass: crew.licenceClass,
        notes: crew.notes,
      })
      .from(crew)
      .where(eq(crew.id, member!.id));
    const changed = (Object.keys(next) as (keyof Profile)[]).filter((k) => (current[k] ?? null) !== next[k]);
    if (changed.length === 0) return;
    await tx.update(crew).set(next).where(eq(crew.id, member!.id));
    await logActivity(actorId, 'update_crew_profile', 'crew', member!.id, { name: member!.name, role: member!.role, changed }, tx);
  });
}

/* ---------- photo ---------- */

/** Put up (or replace) a crew member's photo, kept private. Returns its path; the old file is deleted. Logs `set_crew_photo`. */
export async function setCrewPhoto(crewId: number, file: File, actorId: number, database: DbOrTx = appDb): Promise<string> {
  const [exists] = await database.select({ id: crew.id }).from(crew).where(eq(crew.id, crewId)).limit(1);
  if (!exists) fail('form', NO_CREW);
  const { path: saved } = await saveCrewFile(file, 'photo');
  let old: string | null = null;
  try {
    await (database as Db).transaction(async (tx) => {
      const member = await lockCrew(crewId, tx);
      if (!member) fail('form', NO_CREW);
      old = member!.photoPath;
      await tx.update(crew).set({ photoPath: saved }).where(eq(crew.id, crewId));
      await logActivity(actorId, 'set_crew_photo', 'crew', crewId, { name: member!.name, role: member!.role, replaced: old !== null }, tx);
    });
  } catch (error) {
    await deleteUpload(saved);
    throw error;
  }
  if (old) await deleteUpload(old);
  return saved;
}

/** Take a crew member's photo down and delete its file. Logs `remove_crew_photo`; no photo, no entry. */
export async function removeCrewPhoto(crewId: number, actorId: number, database: DbOrTx = appDb): Promise<void> {
  let old: string | null = null;
  await database.transaction(async (tx) => {
    const member = await lockCrew(crewId, tx);
    if (!member) fail('form', NO_CREW);
    old = member!.photoPath;
    if (!old) return;
    await tx.update(crew).set({ photoPath: null }).where(eq(crew.id, crewId));
    await logActivity(actorId, 'remove_crew_photo', 'crew', crewId, { name: member!.name, role: member!.role }, tx);
  });
  if (old) await deleteUpload(old);
}

/* ---------- documents ---------- */

export type CrewDocumentFile = { id: number; path: string; mime: string; sort: number };

export type CrewDocument = {
  id: number;
  type: DocumentType;
  label: string | null;
  /** As it may be shown: an Aadhaar number masked ("XXXX XXXX 1234"). */
  number: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  notes: string | null;
  createdAt: Date;
  files: CrewDocumentFile[];
};

export type CrewDocumentInput = {
  type: DocumentType;
  number?: string;
  issuedOn?: string;
  expiresOn?: string;
  notes?: string;
  /** The name of an `other` document. */
  label?: string;
};

/** How to say a person has one already: "already has a driving licence". */
const ONE_OF: Record<Exclude<DocumentType, 'other'>, string> = {
  licence: 'a driving licence',
  badge: 'a PSV badge',
  aadhaar: 'an Aadhaar card',
  police: 'a police verification',
  medical: 'a medical fitness certificate',
  address: 'an address proof',
};

type DocDetails = { label: string | null; number: string | null; issuedOn: string | null; expiresOn: string | null; notes: string | null };

/** Tidy and check a document's details. Aadhaar numbers keep only their 12 digits. */
function checkDocument(type: DocumentType, input: Partial<CrewDocumentInput>, now: string): DocDetails {
  const errors: DocumentErrors = {};

  const label = type === 'other' ? oneLine(input.label) : '';
  if (type === 'other' && !label) errors.label = 'Name this document';
  else if (label.length > 64) errors.label = 'Use a shorter name';

  let number = oneLine(input.number);
  if (type === 'aadhaar') {
    number = number.replace(/[\s-]/g, '');
    if (number && !/^\d{12}$/.test(number)) errors.number = 'An Aadhaar number has 12 digits';
  } else {
    number = number.toUpperCase();
    if (number.length > 64) errors.number = 'Keep the number to 64 characters';
  }

  const issuedOn = dateField(input.issuedOn, 'issuedOn', errors);
  if (issuedOn && issuedOn > now) errors.issuedOn = 'The issue date can’t be in the future';
  const expiresOn = dateField(input.expiresOn, 'expiresOn', errors);
  if (issuedOn && expiresOn && expiresOn <= issuedOn) errors.expiresOn = 'The expiry date must be after the issue date';

  const notes = str(input.notes).trim();
  if (notes.length > 500) errors.notes = 'Keep the notes to 500 characters';

  if (Object.keys(errors).length > 0) throw new CrewDocumentError(errors);
  return { label: label || null, number: number || null, issuedOn, expiresOn, notes: notes || null };
}

async function lockDocument(documentId: number, database: DbOrTx) {
  if (!Number.isSafeInteger(documentId) || documentId <= 0) return null;
  const [row] = await database
    .select({
      id: crewDocuments.id,
      crewId: crewDocuments.crewId,
      type: crewDocuments.type,
      label: crewDocuments.label,
      number: crewDocuments.number,
      issuedOn: crewDocuments.issuedOn,
      expiresOn: crewDocuments.expiresOn,
      notes: crewDocuments.notes,
      name: crew.name,
      role: crew.role,
    })
    .from(crewDocuments)
    .innerJoin(crew, eq(crew.id, crewDocuments.crewId))
    .where(eq(crewDocuments.id, documentId))
    .for('update');
  return row ?? null;
}

/**
 * Add a document to a driver's or cleaner's file. A licence and a PSV badge are for drivers only;
 * each kind is kept once per person (a second is refused: change the one on file), except `other`,
 * which takes a name. Logs `add_document` with the kind, never the number. Returns the new id.
 */
export async function addCrewDocument(crewId: number, input: CrewDocumentInput, actorId: number, database: DbOrTx = appDb): Promise<number> {
  const type: unknown = input?.type;
  if (!isDocumentType(type)) fail('type', 'Choose the kind of document');
  const docType = type as DocumentType;
  return database.transaction(async (tx) => {
    const member = await lockCrew(crewId, tx);
    if (!member) fail('form', NO_CREW);
    if (member!.role !== 'driver' && DRIVER_ONLY.includes(docType)) fail('type', `The ${documentTitle(docType).replace(/^Driving/, 'driving')} is for drivers only`);
    const details = checkDocument(docType, input, today());
    if (docType !== 'other') {
      const [same] = await tx
        .select({ id: crewDocuments.id })
        .from(crewDocuments)
        .where(and(eq(crewDocuments.crewId, crewId), eq(crewDocuments.type, docType)))
        .limit(1);
      if (same) fail('type', `${member!.name} already has ${ONE_OF[docType]} on file. Change that one instead.`);
    }
    const [res] = await tx.insert(crewDocuments).values({ crewId, type: docType, ...details });
    const id = Number(res.insertId);
    await logActivity(actorId, 'add_document', 'crew', crewId, { name: member!.name, role: member!.role, type: docType, documentId: id }, tx);
    return id;
  });
}

/**
 * Change a document's number, dates, notes or name (`other`). A field left out stays as it is;
 * blank clears it. Its kind stays. Logs `update_document` with what changed (never the number
 * itself); no change, no entry.
 */
export async function updateCrewDocument(
  documentId: number,
  input: Partial<Omit<CrewDocumentInput, 'type'>>,
  actorId: number,
  database: DbOrTx = appDb,
): Promise<void> {
  await database.transaction(async (tx) => {
    const doc = await lockDocument(documentId, tx);
    if (!doc) fail('form', NO_DOCUMENT);
    const d = doc!;
    const keep = (key: keyof DocDetails, value: unknown) => (value === undefined ? (d[key] ?? '') : value);
    const next = checkDocument(
      d.type,
      {
        label: keep('label', input?.label) as string,
        number: keep('number', input?.number) as string,
        issuedOn: keep('issuedOn', input?.issuedOn) as string,
        expiresOn: keep('expiresOn', input?.expiresOn) as string,
        notes: keep('notes', input?.notes) as string,
      },
      today(),
    );
    const changed = (Object.keys(next) as (keyof DocDetails)[]).filter((k) => (d[k] ?? null) !== next[k]);
    if (changed.length === 0) return;
    await tx.update(crewDocuments).set(next).where(eq(crewDocuments.id, d.id));
    await logActivity(actorId, 'update_document', 'crew', d.crewId, { name: d.name, role: d.role, type: d.type, documentId: d.id, changed }, tx);
  });
}

/** Delete a document and every file of it. Logs `delete_document`. Returns its crew member, or null if it was gone. */
export async function deleteCrewDocument(documentId: number, actorId: number, database: DbOrTx = appDb): Promise<number | null> {
  let paths: string[] = [];
  const crewId = await database.transaction(async (tx) => {
    const doc = await lockDocument(documentId, tx);
    if (!doc) return null;
    const files = await tx.select({ path: crewDocumentFiles.path }).from(crewDocumentFiles).where(eq(crewDocumentFiles.documentId, doc.id));
    paths = files.map((f) => f.path);
    await tx.delete(crewDocumentFiles).where(eq(crewDocumentFiles.documentId, doc.id));
    await tx.delete(crewDocuments).where(eq(crewDocuments.id, doc.id));
    await logActivity(actorId, 'delete_document', 'crew', doc.crewId, { name: doc.name, role: doc.role, type: doc.type, documentId: doc.id, files: paths.length }, tx);
    return doc.crewId;
  });
  // the rows are gone first: a file that fails to delete is only an orphan, never a broken link
  for (const p of paths) await deleteUpload(p);
  return crewId;
}

/**
 * Add a copy (an image or a PDF, under 10 MB, checked by its bytes) to a document: up to 4 each,
 * kept in order. Logs `add_document_file`. A save that fails leaves no file behind.
 */
export async function addCrewDocumentFile(documentId: number, file: File, actorId: number, database: DbOrTx = appDb): Promise<CrewDocumentFile> {
  const count = async (db: DbOrTx) => {
    const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(crewDocumentFiles).where(eq(crewDocumentFiles.documentId, documentId));
    return Number(n);
  };
  const tooMany = `A document can have up to ${MAX_DOCUMENT_FILES} files. Remove one first.`;
  if (!(await lockDocument(documentId, database))) fail('file', NO_DOCUMENT);
  if ((await count(database)) >= MAX_DOCUMENT_FILES) fail('file', tooMany);
  const saved = await saveCrewFile(file, 'document');
  try {
    return await (database as Db).transaction(async (tx) => {
      const doc = await lockDocument(documentId, tx);
      if (!doc) fail('file', NO_DOCUMENT);
      // checked again under the lock: two uploads racing for the last place
      if ((await count(tx)) >= MAX_DOCUMENT_FILES) fail('file', tooMany);
      const [{ top }] = await tx
        .select({ top: sql<number | null>`max(${crewDocumentFiles.sort})` })
        .from(crewDocumentFiles)
        .where(eq(crewDocumentFiles.documentId, documentId));
      const sort = top == null ? 0 : Number(top) + 1;
      const [res] = await tx.insert(crewDocumentFiles).values({ documentId, path: saved.path, mime: saved.mime, sort });
      const id = Number(res.insertId);
      await logActivity(actorId, 'add_document_file', 'crew', doc!.crewId, { name: doc!.name, role: doc!.role, type: doc!.type, documentId, fileId: id }, tx);
      return { id, path: saved.path, mime: saved.mime, sort };
    });
  } catch (error) {
    await deleteUpload(saved.path);
    throw error;
  }
}

/** Remove one copy from a document, then its file. Logs `remove_document_file`. Returns the document, or null if the file was gone. */
export async function removeCrewDocumentFile(fileId: number, actorId: number, database: DbOrTx = appDb): Promise<number | null> {
  if (!Number.isSafeInteger(fileId) || fileId <= 0) return null;
  let gone: string | null = null;
  const documentId = await database.transaction(async (tx) => {
    // the document row first, then the file: the same order as adding a copy and deleting a
    // document, so two of these at once wait for each other instead of deadlocking
    const [seen] = await tx.select({ documentId: crewDocumentFiles.documentId }).from(crewDocumentFiles).where(eq(crewDocumentFiles.id, fileId));
    if (!seen) return null;
    const doc = await lockDocument(seen.documentId, tx);
    const [f] = await tx.select().from(crewDocumentFiles).where(eq(crewDocumentFiles.id, fileId)).for('update');
    if (!f) return null;
    await tx.delete(crewDocumentFiles).where(eq(crewDocumentFiles.id, fileId));
    if (doc) {
      await logActivity(actorId, 'remove_document_file', 'crew', doc.crewId, { name: doc.name, role: doc.role, type: doc.type, documentId: doc.id, fileId }, tx);
    }
    gone = f.path;
    return f.documentId;
  });
  if (gone) await deleteUpload(gone);
  return documentId;
}

/**
 * A document's full number, for an admin who pressed Show (an Aadhaar is otherwise always masked).
 * Logs `view_document` with the kind, never the number. Null when the document is gone.
 */
export async function crewDocumentNumber(documentId: number, actorId: number, database: DbOrTx = appDb): Promise<string | null> {
  const doc = await lockDocument(documentId, database);
  if (!doc) return null;
  await logActivity(actorId, 'view_document', 'crew', doc.crewId, { name: doc.name, role: doc.role, type: doc.type, documentId: doc.id, what: 'number' }, database);
  return doc.number ?? '';
}

/* ---------- reading ---------- */

const typeOrder = (t: DocumentType) => DOCUMENT_TYPES.indexOf(t);

/** A person's documents in the file's order (licence first, others last), each with its copies. Aadhaar numbers come masked. */
export async function listCrewDocuments(crewId: number, database: DbOrTx = appDb): Promise<CrewDocument[]> {
  if (!Number.isSafeInteger(crewId) || crewId <= 0) return [];
  const docs = await database.select().from(crewDocuments).where(eq(crewDocuments.crewId, crewId)).orderBy(asc(crewDocuments.id));
  if (docs.length === 0) return [];
  const files = await database
    .select({ id: crewDocumentFiles.id, documentId: crewDocumentFiles.documentId, path: crewDocumentFiles.path, mime: crewDocumentFiles.mime, sort: crewDocumentFiles.sort })
    .from(crewDocumentFiles)
    .where(inArray(crewDocumentFiles.documentId, docs.map((d) => d.id)))
    .orderBy(asc(crewDocumentFiles.sort), asc(crewDocumentFiles.id));
  return docs
    .map((d) => ({
      id: d.id,
      type: d.type,
      label: d.label,
      number: d.type === 'aadhaar' && d.number ? maskAadhaar(d.number) : d.number,
      issuedOn: d.issuedOn,
      expiresOn: d.expiresOn,
      notes: d.notes,
      createdAt: d.createdAt,
      files: files.filter((f) => f.documentId === d.id).map(({ id, path: p, mime, sort }) => ({ id, path: p, mime, sort })),
    }))
    .sort((a, b) => typeOrder(a.type) - typeOrder(b.type) || a.id - b.id);
}

export type WorstDocument = { status: ExpiryStatus; days: number | null; type: DocumentType | null; label: string | null };

export type CrewListEntry = CrewMember & {
  /** The document nearest to (or furthest past) its expiry on `today`. */
  worst: WorstDocument;
  /** A driver with no driving licence on file. */
  noLicence: boolean;
  /** How many documents are on file. */
  documents: number;
};

/** listCrew, with each person's most pressing document for the crew list's Documents column. */
export async function listCrewWithDocuments(
  filter: { role?: CrewRole; q?: string; status?: CrewStatus },
  on: string,
  database: DbOrTx = appDb,
): Promise<CrewListEntry[]> {
  const people = await listCrew(filter, database);
  if (people.length === 0) return [];
  const docs = await database
    .select({ crewId: crewDocuments.crewId, type: crewDocuments.type, label: crewDocuments.label, expiresOn: crewDocuments.expiresOn })
    .from(crewDocuments)
    .where(inArray(crewDocuments.crewId, people.map((p) => p.id)));
  return people.map((p) => {
    const mine = docs.filter((d) => d.crewId === p.id);
    const statuses = mine.map((d) => ({ ...documentStatus(d.expiresOn, on), type: d.type, label: d.label }));
    return {
      ...p,
      worst: { type: null, label: null, ...worstStatus(statuses) },
      noLicence: p.role === 'driver' && !mine.some((d) => d.type === 'licence'),
      documents: mine.length,
    };
  });
}

export type RenewalEntry = {
  crewId: number;
  name: string;
  role: CrewRole;
  type: DocumentType;
  label: string | null;
  expiresOn: string;
  status: ExpiryStatus;
  days: number;
};

/** The documents of active crew that have expired or run out within 30 days of `today`, soonest first. */
export async function documentsNeedingRenewal(on: string, database: DbOrTx = appDb): Promise<RenewalEntry[]> {
  const rows = await database
    .select({
      crewId: crew.id,
      name: crew.name,
      role: crew.role,
      type: crewDocuments.type,
      label: crewDocuments.label,
      expiresOn: crewDocuments.expiresOn,
    })
    .from(crewDocuments)
    .innerJoin(crew, eq(crew.id, crewDocuments.crewId))
    .where(and(eq(crew.status, 'active'), isNotNull(crewDocuments.expiresOn), lte(crewDocuments.expiresOn, addDays(on, SOON_DAYS))))
    .orderBy(asc(crewDocuments.expiresOn), asc(crew.name), asc(crewDocuments.id));
  return rows.map((r) => {
    const s = documentStatus(r.expiresOn, on);
    return { ...r, expiresOn: r.expiresOn!, status: s.status, days: s.days! };
  });
}

/**
 * Whether a driver may be put on a trip on `onDate` (for the schedule and trip forms): refused for a
 * driving licence that has expired by then (or someone who is not an active driver); allowed with a
 * warning when no licence is on file or the PSV badge has expired.
 */
export async function driverCanDrive(crewId: number, onDate: string, database: DbOrTx = appDb): Promise<{ ok: boolean; problems: string[] }> {
  const [member] = Number.isSafeInteger(crewId) && crewId > 0
    ? await database.select({ role: crew.role, name: crew.name, status: crew.status }).from(crew).where(eq(crew.id, crewId)).limit(1)
    : [];
  if (!member) return { ok: false, problems: [NO_CREW] };
  if (member.role !== 'driver') return { ok: false, problems: [`${member.name} is not a driver`] };
  if (member.status !== 'active') return { ok: false, problems: [`${member.name} is disabled`] };

  const docs = await database
    .select({ type: crewDocuments.type, expiresOn: crewDocuments.expiresOn })
    .from(crewDocuments)
    .where(and(eq(crewDocuments.crewId, crewId), inArray(crewDocuments.type, ['licence', 'badge'])));
  const licence = docs.find((d) => d.type === 'licence');
  const badge = docs.find((d) => d.type === 'badge');
  const problems: string[] = [];
  let ok = true;
  if (!licence) problems.push('No driving licence on file');
  else if (documentStatus(licence.expiresOn, onDate).status === 'expired') {
    ok = false;
    problems.push(`Driving licence expired on ${formatDateKey(licence.expiresOn!)}`);
  }
  if (badge && documentStatus(badge.expiresOn, onDate).status === 'expired') {
    problems.push(`PSV badge expired on ${formatDateKey(badge.expiresOn!)}`);
  }
  return { ok, problems };
}

/* ---------- private files ---------- */

export type CrewFileRecord =
  | { kind: 'photo'; crewId: number }
  | { kind: 'document'; crewId: number; documentId: number; fileId: number; type: DocumentType; mime: string; name: string; role: CrewRole };

/** What a stored private path belongs to, or null when no crew photo or document file has it. */
export async function getCrewFile(relative: string, database: DbOrTx = appDb): Promise<CrewFileRecord | null> {
  const [doc] = await database
    .select({
      fileId: crewDocumentFiles.id,
      mime: crewDocumentFiles.mime,
      documentId: crewDocuments.id,
      type: crewDocuments.type,
      crewId: crew.id,
      name: crew.name,
      role: crew.role,
    })
    .from(crewDocumentFiles)
    .innerJoin(crewDocuments, eq(crewDocuments.id, crewDocumentFiles.documentId))
    .innerJoin(crew, eq(crew.id, crewDocuments.crewId))
    .where(eq(crewDocumentFiles.path, relative))
    .limit(1);
  if (doc) return { kind: 'document', ...doc };
  const [photo] = await database.select({ crewId: crew.id }).from(crew).where(eq(crew.photoPath, relative)).limit(1);
  return photo ? { kind: 'photo', crewId: photo.crewId } : null;
}

const EXT_MIME: Record<string, string> = { '.jpg': MIME.jpg, '.png': MIME.png, '.webp': MIME.webp, '.pdf': MIME.pdf };

const notFound = () =>
  new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });

/** Whether /admin/files was asked for a thumbnail (`?thumb=1`, the small copies on a crew page). */
export function isThumbRequest(url: string): boolean {
  try {
    return new URL(url).searchParams.get('thumb') === '1';
  } catch {
    return false;
  }
}

/** How wide a thumbnail is: twice the 72px it is shown at, for sharp screens. */
export const THUMB_WIDTH = 160;

/** The placeholder thumbnail of a PDF copy: a page with "PDF" on it, in the staff colours. Nothing is rendered from the PDF. */
const PDF_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${THUMB_WIDTH}" height="${THUMB_WIDTH}" viewBox="0 0 160 160">
<rect width="160" height="160" fill="#f3efe8"/>
<path d="M52 28h40l24 24v80a6 6 0 0 1-6 6H52a6 6 0 0 1-6-6V34a6 6 0 0 1 6-6z" fill="#fdfbf7" stroke="#b9ab98" stroke-width="3"/>
<path d="M92 28v24h24" fill="none" stroke="#b9ab98" stroke-width="3"/>
<text x="81" y="104" font-family="Arial, sans-serif" font-size="24" font-weight="700" text-anchor="middle" fill="#6b5a4c">PDF</text>
</svg>`;

/**
 * The small picture of a copy for the crew page: a WebP at most THUMB_WIDTH wide made from the
 * private original (turned upright from its camera data), or the PDF placeholder. Never the
 * original's bytes. Null when the image can't be read.
 */
async function thumbnailOf(body: Buffer, type: string): Promise<Buffer | null> {
  try {
    // loaded here, not at the top: sharp is a native module, and if a host's system can't load it
    // only the thumbnail goes missing, never every page that imports this file
    const { default: sharp } = await import('sharp');
    if (type === MIME.pdf) return await sharp(Buffer.from(PDF_THUMB_SVG)).webp({ quality: 80 }).toBuffer();
    return await sharp(body, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: THUMB_WIDTH, height: THUMB_WIDTH * 2, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * The body of /admin/files/<path>, once requireRole('admin') has passed: a crew photo or document
 * file, and only one the database knows about, under private/. Never cached anywhere (`private,
 * no-store`), sniffing off, shown inline. Opening a document's file logs `view_document`. A
 * thumbnail (`thumb`, the small copies on the crew page) is a downscaled WebP made here, or a
 * placeholder for a PDF, never the original; it is not a look, so it is not logged.
 */
export async function serveCrewFile(
  segments: string[],
  actorId: number,
  database: DbOrTx = appDb,
  options: { thumb?: boolean } = {},
): Promise<Response> {
  if (!Array.isArray(segments) || segments[0] !== 'private') return notFound();
  const target = uploadTarget(segments);
  if (!target) return notFound();
  const relative = segments.join('/');
  const record = await getCrewFile(relative, database);
  if (!record) return notFound();
  const type = record.kind === 'document' ? record.mime : EXT_MIME[path.extname(relative).toLowerCase()];
  if (!type || !Object.values(MIME).includes(type)) return notFound();

  let body: Buffer;
  try {
    if (!(await stat(target)).isFile()) return notFound();
    body = await readFile(target);
  } catch {
    return notFound();
  }
  if (options.thumb === true) {
    const small = await thumbnailOf(body, type);
    if (!small) return notFound();
    return new Response(new Uint8Array(small), {
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': String(small.length),
        'Content-Disposition': 'inline; filename="thumbnail.webp"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  if (record.kind === 'document') {
    await logActivity(actorId, 'view_document', 'crew', record.crewId, {
      name: record.name,
      role: record.role,
      type: record.type,
      documentId: record.documentId,
      fileId: record.fileId,
    }, database);
  }
  const fileName = record.kind === 'document' ? `${record.type}-${record.fileId}${path.extname(relative)}` : `photo${path.extname(relative)}`;
  return new Response(new Uint8Array(body), {
    headers: {
      'Content-Type': type,
      'Content-Length': String(body.length),
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
