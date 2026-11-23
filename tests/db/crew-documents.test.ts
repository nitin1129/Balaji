import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, crewDocumentFiles, crewDocuments, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { addDays } from '@/lib/domain/documents';
import { parseActivityData } from '@/lib/server/activity';
import { createCrew, getCrew } from '@/lib/server/crew';
import {
  CrewDocumentError,
  addCrewDocument,
  addCrewDocumentFile,
  crewDocumentNumber,
  deleteCrewDocument,
  documentsNeedingRenewal,
  driverCanDrive,
  getCrewFile,
  isThumbRequest,
  listCrewDocuments,
  listCrewWithDocuments,
  removeCrewDocumentFile,
  removeCrewPhoto,
  serveCrewFile,
  setCrewPhoto,
  updateCrewDocument,
  updateCrewProfile,
} from '@/lib/server/crew-documents';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';
import { drizzle } from 'drizzle-orm/mysql2';
import sharp from 'sharp';
import { createPool } from 'mysql2/promise';
import * as schema from '@/lib/db/schema';

// the admin files route asks requireRole first: stand in for the signed-in person
const guard = vi.hoisted(() => ({ requireRole: vi.fn() }));
vi.mock('@/lib/server/guard', () => guard);

// files go to a throwaway folder: the env is read on first use, after this line
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busradio-crew-files-'));
process.env.UPLOAD_DIR = uploadDir;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const file = (bytes: Buffer | string, name: string) => new File([new Uint8Array(Buffer.from(bytes))], name);

const TODAY = '2026-11-23';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  guard.requireRole.mockReset();
});

afterAll(async () => {
  await closeTestDb();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

async function addAdmin() {
  const [res] = await db.insert(users).values({ role: 'admin', name: 'Owner', email: 'owner@bustickets.local', status: 'active' });
  return Number(res.insertId);
}

const addDriver = (owner: number, name = 'Murugan K', phone = '9840012345') => createCrew({ role: 'driver', name, phone }, owner, db);
const addCleaner = (owner: number) => createCrew({ role: 'cleaner', name: 'Selvi', phone: '9123456780' }, owner, db);
const onDisk = (relative: string) => fs.existsSync(path.join(uploadDir, relative));

describe('updateCrewProfile', () => {
  it('saves the personal details, tidied, and logs which fields changed', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    await updateCrewProfile(
      id,
      {
        dob: '1984-06-02',
        bloodGroup: 'b+',
        joinedOn: '2019-04-01',
        address: '  12, North Street\n Madurai  ',
        emergencyName: ' Lakshmi ',
        emergencyPhone: '98400 55555',
        licenceClass: ' transport ',
        notes: '',
      },
      owner,
      db,
    );
    await expect(getCrew(id, db)).resolves.toMatchObject({
      dob: '1984-06-02',
      bloodGroup: 'B+',
      joinedOn: '2019-04-01',
      address: '12, North Street\nMadurai',
      emergencyName: 'Lakshmi',
      emergencyPhone: '9840055555',
      licenceClass: 'TRANSPORT',
      notes: null,
    });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'update_crew_profile'));
    expect(parseActivityData(log.data)).toMatchObject({ name: 'Murugan K', role: 'driver' });
  });

  it('refuses a bad date, a birthday in the future, a strange blood group and a bad emergency phone', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const error = (await updateCrewProfile(
      id,
      { dob: '2099-01-01', bloodGroup: 'C', joinedOn: '2026-02-30', emergencyPhone: '123' },
      owner,
      db,
    ).catch((e: unknown) => e)) as CrewDocumentError;
    expect(error).toBeInstanceOf(CrewDocumentError);
    expect(Object.keys(error.fields).sort()).toEqual(['bloodGroup', 'dob', 'emergencyPhone', 'joinedOn']);
  });
});

describe('crew photo', () => {
  it('keeps the photo in the private folder, replaces it and removes the old file', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const first = await setCrewPhoto(id, file(PNG, 'me.png'), owner, db);
    expect(first).toMatch(/^private\/crew\//);
    expect(onDisk(first)).toBe(true);
    const second = await setCrewPhoto(id, file(PNG, 'me2.png'), owner, db);
    expect(onDisk(first)).toBe(false);
    expect((await getCrew(id, db))!.photoPath).toBe(second);
    await removeCrewPhoto(id, owner, db);
    expect(onDisk(second)).toBe(false);
    expect((await getCrew(id, db))!.photoPath).toBeNull();
    await expect(setCrewPhoto(id, file(PDF, 'me.pdf'), owner, db)).rejects.toThrow('Only JPEG, PNG or WebP images');
  });
});

describe('crew documents', () => {
  it('adds a licence with its expiry and files, and the list shows its worst status', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const licence = await addCrewDocument(id, { type: 'licence', number: ' tn58 2010 0004321 ', issuedOn: '2010-03-01', expiresOn: addDays(TODAY, 20) }, owner, db);
    await addCrewDocumentFile(licence, file(PNG, 'front.png'), owner, db);
    await addCrewDocumentFile(licence, file(PDF, 'back.pdf'), owner, db);
    await addCrewDocument(id, { type: 'medical', expiresOn: addDays(TODAY, 200) }, owner, db);

    const docs = await listCrewDocuments(id, db);
    expect(docs.map((d) => d.type)).toEqual(['licence', 'medical']);
    expect(docs[0]).toMatchObject({ number: 'TN58 2010 0004321', issuedOn: '2010-03-01', expiresOn: addDays(TODAY, 20) });
    expect(docs[0].files.map((f) => f.mime)).toEqual(['image/png', 'application/pdf']);
    expect(docs[0].files.every((f) => f.path.startsWith('private/crew/'))).toBe(true);

    const [row] = (await listCrewWithDocuments({}, TODAY, db)).filter((c) => c.id === id);
    expect(row.worst).toEqual({ status: 'soon', days: 20, type: 'licence', label: null });

    // the log says what kind of document, never its number
    const logs = await db.select().from(activityLog);
    const added = logs.find((l) => l.action === 'add_document')!;
    expect(parseActivityData(added.data)).toMatchObject({ type: 'licence', documentId: licence });
    expect(JSON.stringify(logs.map((l) => l.data))).not.toContain('0004321');
    expect(logs.filter((l) => l.action === 'add_document_file')).toHaveLength(2);
  });

  it('keeps an Aadhaar number as digits, shows it masked, and logs an explicit look', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'aadhaar', number: '1234 5678 9012' }, owner, db);
    const [listed] = await listCrewDocuments(id, db);
    expect(listed.number).toBe('XXXX XXXX 9012');
    await expect(crewDocumentNumber(doc, owner, db)).resolves.toBe('123456789012');
    const logs = await db.select().from(activityLog);
    expect(logs.map((l) => l.action)).toContain('view_document');
    expect(JSON.stringify(logs.map((l) => l.data))).not.toContain('123456789012');
    await expect(addCrewDocument(id, { type: 'aadhaar', number: '1234' }, owner, db)).rejects.toThrow();
  });

  it('allows one of each kind per person (other is open), and the licence and badge for drivers only', async () => {
    const owner = await addAdmin();
    const driver = await addDriver(owner);
    const cleaner = await addCleaner(owner);
    await addCrewDocument(driver, { type: 'licence' }, owner, db);
    await expect(addCrewDocument(driver, { type: 'licence' }, owner, db)).rejects.toThrow(/already has a driving licence/i);
    await expect(addCrewDocument(cleaner, { type: 'badge' }, owner, db)).rejects.toThrow(/drivers only/i);
    await addCrewDocument(driver, { type: 'other', label: 'Bank passbook' }, owner, db);
    await addCrewDocument(driver, { type: 'other', label: 'Training certificate' }, owner, db);
    await expect(addCrewDocument(driver, { type: 'other' }, owner, db)).rejects.toThrow('Name this document');
    await expect(addCrewDocument(driver, { type: 'medical', issuedOn: '2026-05-01', expiresOn: '2026-04-01' }, owner, db)).rejects.toThrow(
      'The expiry date must be after the issue date',
    );
  });

  it('changes a document and logs it, without the number', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'badge', number: 'B-1', expiresOn: '2026-01-01' }, owner, db);
    await updateCrewDocument(doc, { number: 'B-2', expiresOn: '2028-01-01' }, owner, db);
    const [d] = await listCrewDocuments(id, db);
    expect(d).toMatchObject({ number: 'B-2', expiresOn: '2028-01-01' });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'update_document'));
    expect(parseActivityData(log.data)).toMatchObject({ type: 'badge', changed: ['number', 'expiresOn'] });
    expect(JSON.stringify(log.data)).not.toContain('B-2');
  });

  it('takes up to 4 files per document', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'address' }, owner, db);
    for (let i = 0; i < 4; i++) await addCrewDocumentFile(doc, file(PNG, `p${i}.png`), owner, db);
    await expect(addCrewDocumentFile(doc, file(PNG, 'p5.png'), owner, db)).rejects.toThrow('A document can have up to 4 files');
  });

  it('removes one file, and deleting a document removes its files', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'licence' }, owner, db);
    const a = await addCrewDocumentFile(doc, file(PNG, 'a.png'), owner, db);
    const b = await addCrewDocumentFile(doc, file(PDF, 'b.pdf'), owner, db);
    await removeCrewDocumentFile(a.id, owner, db);
    expect(onDisk(a.path)).toBe(false);
    expect(onDisk(b.path)).toBe(true);

    await deleteCrewDocument(doc, owner, db);
    expect(onDisk(b.path)).toBe(false);
    expect(await db.select().from(crewDocuments)).toHaveLength(0);
    expect(await db.select().from(crewDocumentFiles)).toHaveLength(0);
    const actions = (await db.select().from(activityLog)).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['remove_document_file', 'delete_document']));
  });
});

describe('lock order', () => {
  it('removing a copy locks the document row first, then the file, like adding and deleting do', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'licence' }, owner, db);
    const a = await addCrewDocumentFile(doc, file(PNG, 'a.png'), owner, db);

    // a second handle on the test database that writes down every statement it sends
    const sent: string[] = [];
    const pool = createPool({ uri: process.env.TEST_DATABASE_URL!, timezone: 'Z', connectionLimit: 1 });
    try {
      const logged = drizzle(pool, { schema, mode: 'default', logger: { logQuery: (query) => sent.push(query) } });
      await removeCrewDocumentFile(a.id, owner, logged);
    } finally {
      await pool.end();
    }
    const locks = sent.filter((q) => /for update/i.test(q));
    const docLock = locks.findIndex((q) => /from `crew_documents`/i.test(q));
    const fileLock = locks.findIndex((q) => /from `crew_document_files`/i.test(q));
    expect(docLock).toBeGreaterThanOrEqual(0);
    expect(fileLock).toBeGreaterThanOrEqual(0);
    expect(docLock).toBeLessThan(fileLock);
    expect(await db.select().from(crewDocumentFiles)).toHaveLength(0);
    expect(onDisk(a.path)).toBe(false);
  });

  it('a copy removed twice is gone the second time, and nothing else changes', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'licence' }, owner, db);
    const a = await addCrewDocumentFile(doc, file(PNG, 'a.png'), owner, db);
    const b = await addCrewDocumentFile(doc, file(PNG, 'b.png'), owner, db);
    expect(await removeCrewDocumentFile(a.id, owner, db)).toBe(doc);
    expect(await removeCrewDocumentFile(a.id, owner, db)).toBeNull();
    expect((await db.select().from(crewDocumentFiles)).map((f) => f.id)).toEqual([b.id]);
  });
});

describe('documentsNeedingRenewal', () => {
  it('lists expired and soon-to-expire documents of active crew, nearest first', async () => {
    const owner = await addAdmin();
    const murugan = await addDriver(owner);
    const selvi = await addCleaner(owner);
    await addCrewDocument(murugan, { type: 'badge', expiresOn: addDays(TODAY, 10) }, owner, db);
    await addCrewDocument(murugan, { type: 'licence', expiresOn: addDays(TODAY, 400) }, owner, db);
    await addCrewDocument(selvi, { type: 'medical', expiresOn: addDays(TODAY, -3) }, owner, db);
    await addCrewDocument(selvi, { type: 'aadhaar' }, owner, db);

    const rows = await documentsNeedingRenewal(TODAY, db);
    expect(rows).toEqual([
      { crewId: selvi, name: 'Selvi', role: 'cleaner', type: 'medical', label: null, expiresOn: addDays(TODAY, -3), status: 'expired', days: -3 },
      { crewId: murugan, name: 'Murugan K', role: 'driver', type: 'badge', label: null, expiresOn: addDays(TODAY, 10), status: 'soon', days: 10 },
    ]);
  });
});

describe('driverCanDrive', () => {
  it('refuses an expired licence, warns about an expired badge and a missing licence', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const none = await driverCanDrive(id, TODAY, db);
    expect(none.ok).toBe(true);
    expect(none.problems).toEqual(['No driving licence on file']);

    const licence = await addCrewDocument(id, { type: 'licence', expiresOn: addDays(TODAY, -1) }, owner, db);
    await addCrewDocument(id, { type: 'badge', expiresOn: addDays(TODAY, -5) }, owner, db);
    const expired = await driverCanDrive(id, TODAY, db);
    expect(expired.ok).toBe(false);
    expect(expired.problems).toEqual([expect.stringMatching(/licence expired/i), expect.stringMatching(/badge expired/i)]);

    await updateCrewDocument(licence, { expiresOn: addDays(TODAY, 100) }, owner, db);
    const fine = await driverCanDrive(id, TODAY, db);
    expect(fine.ok).toBe(true);
    // on a later date the same licence has run out
    expect((await driverCanDrive(id, addDays(TODAY, 101), db)).ok).toBe(false);
  });
});

describe('private files', () => {
  const callRoute = async (segments: string[]) => {
    const { GET } = await import('@/app/(staff)/admin/files/[...path]/route');
    return GET(new Request('http://localhost:3000/admin/files/x'), { params: Promise.resolve({ path: segments }) });
  };

  it('the admin files route refuses a signed-out visitor before looking at anything', async () => {
    guard.requireRole.mockRejectedValue(Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' }));
    await expect(callRoute(['private', 'crew', 'a.png'])).rejects.toThrow('NEXT_REDIRECT');
    expect(guard.requireRole).toHaveBeenCalledWith('admin');
  });

  it('the admin files route refuses a signed-in non-admin', async () => {
    guard.requireRole.mockRejectedValue(Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }));
    await expect(callRoute(['private', 'crew', 'a.png'])).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(guard.requireRole).toHaveBeenCalledWith('admin');
  });

  it('serves a document file to an admin, private and never cached, and logs the view', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'licence' }, owner, db);
    const saved = await addCrewDocumentFile(doc, file(PDF, 'l.pdf'), owner, db);

    const res = await serveCrewFile(saved.path.split('/'), owner, db);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-disposition')).toMatch(/^inline/);
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true);
    const [view] = await db.select().from(activityLog).where(eq(activityLog.action, 'view_document'));
    expect(parseActivityData(view.data)).toMatchObject({ type: 'licence', documentId: doc });

    // a photo is served too; anything not on file, or outside private/, is not
    const photo = await setCrewPhoto(id, file(PNG, 'me.png'), owner, db);
    expect((await serveCrewFile(photo.split('/'), owner, db)).status).toBe(200);
    expect((await getCrewFile(photo, db))?.kind).toBe('photo');
    fs.mkdirSync(path.join(uploadDir, 'private', 'crew'), { recursive: true });
    fs.writeFileSync(path.join(uploadDir, 'private', 'crew', 'stray.png'), PNG);
    expect((await serveCrewFile(['private', 'crew', 'stray.png'], owner, db)).status).toBe(404);
    expect((await serveCrewFile(['private', '..', '..', 'x.png'], owner, db)).status).toBe(404);
    expect((await serveCrewFile(['bus-photos', 'a.png'], owner, db)).status).toBe(404);
  });

  it('a thumbnail is a small WebP made from the original, never the original bytes, and is not logged', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'licence' }, owner, db);
    // a full-size photo of a licence: 1600 x 1000
    const big = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#c8b49a' } }).jpeg({ quality: 92 }).toBuffer();
    const image = await addCrewDocumentFile(doc, file(big, 'l.jpg'), owner, db);
    const views = async () => (await db.select().from(activityLog).where(eq(activityLog.action, 'view_document'))).length;

    const thumb = await serveCrewFile(image.path.split('/'), owner, db, { thumb: true });
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('content-type')).toBe('image/webp');
    expect(thumb.headers.get('cache-control')).toBe('private, no-store');
    expect(thumb.headers.get('x-content-type-options')).toBe('nosniff');
    const bytes = Buffer.from(await thumb.arrayBuffer());
    expect(bytes.equals(big)).toBe(false);
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBeLessThanOrEqual(160);
    expect(bytes.length).toBeLessThan(20_000);
    expect(await views()).toBe(0);

    // opening it full size (the new-tab link) gives the original and is logged
    const full = await serveCrewFile(image.path.split('/'), owner, db);
    expect(Buffer.from(await full.arrayBuffer()).equals(big)).toBe(true);
    expect(await views()).toBe(1);
  });

  it('a PDF thumbnail is a placeholder image, never the PDF, and is not logged; the PDF itself is', async () => {
    const owner = await addAdmin();
    const id = await addDriver(owner);
    const doc = await addCrewDocument(id, { type: 'licence' }, owner, db);
    const pdf = await addCrewDocumentFile(doc, file(PDF, 'l.pdf'), owner, db);
    const views = async () => (await db.select().from(activityLog).where(eq(activityLog.action, 'view_document'))).length;

    const thumb = await serveCrewFile(pdf.path.split('/'), owner, db, { thumb: true });
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('content-type')).toBe('image/webp');
    expect(thumb.headers.get('cache-control')).toBe('private, no-store');
    const bytes = Buffer.from(await thumb.arrayBuffer());
    expect(bytes.includes(Buffer.from('%PDF'))).toBe(false);
    expect((await sharp(bytes).metadata()).width).toBeLessThanOrEqual(160);
    expect(await views()).toBe(0);

    expect((await serveCrewFile(pdf.path.split('/'), owner, db)).headers.get('content-type')).toBe('application/pdf');
    expect(await views()).toBe(1);
  });

  it('a thumbnail of a file not on record is still refused', async () => {
    const owner = await addAdmin();
    expect((await serveCrewFile(['private', 'crew', 'stray.png'], owner, db, { thumb: true })).status).toBe(404);
  });

  it('only ?thumb=1 asks for a thumbnail', () => {
    expect(isThumbRequest('http://localhost:3000/admin/files/private/crew/a.png?thumb=1')).toBe(true);
    expect(isThumbRequest('http://localhost:3000/admin/files/private/crew/a.png')).toBe(false);
    expect(isThumbRequest('http://localhost:3000/admin/files/private/crew/a.png?thumb=0')).toBe(false);
    expect(isThumbRequest('not a url')).toBe(false);
  });
});
