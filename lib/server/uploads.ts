import { createHash, randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '@/lib/env';

export type UploadFolder = 'bus-photos' | 'private/payments';

/** A refusal the person who uploaded can be shown as it is. */
export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

const MAX_BYTES = 10 * 1024 * 1024;

type ImageKind = 'jpg' | 'png' | 'webp';
type Kind = ImageKind | 'pdf';

/** The media type each stored extension is served as. */
export const MIME: Record<Kind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

/**
 * Where a crew member's photo and the copies of their paperwork live: under UPLOAD_DIR but never
 * served by the public /uploads route. Only /admin/files, for admins, hands them out.
 */
export const PRIVATE_CREW_FOLDER = 'private/crew';

/**
 * Payment screenshots sent in a chat: under UPLOAD_DIR but never served by /uploads. Only
 * /files/payments hands them out, to the people allowed to see that chat (lib/server/chat.ts).
 */
export const PRIVATE_PAYMENTS_FOLDER = 'private/payments';

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);

/** What the first bytes say the file is. The name and the browser's type are never trusted. */
function detect(head: Uint8Array): Kind | null {
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // "%PDF-"
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  // WebP is "RIFF", a 4-byte length, then "WEBP"
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  return null;
}

/**
 * Check a picture and store it under UPLOAD_DIR/<folder>/ with a random name.
 * Returns the path relative to UPLOAD_DIR, with forward slashes (served at /uploads/<path>).
 */
export async function saveImage(file: File, folder: UploadFolder): Promise<{ path: string }> {
  // the size is known up front, so a huge file is refused before any of it is read
  if (file.size >= MAX_BYTES) throw new UploadError('Images must be under 10 MB');

  const kind = await kindOf(file);
  if (!kind || kind === 'pdf') throw new UploadError('Only JPEG, PNG or WebP images');
  return { path: await store(file, folder, kind) };
}

/**
 * Keep a payment screenshot (JPEG, PNG or WebP by its first bytes, under 10 MB) in the private
 * payments folder. Returns its path relative to UPLOAD_DIR, the media type, the size and the
 * SHA-256 of its bytes (the same screenshot sent twice has the same hash).
 */
export async function savePaymentScreenshot(file: File): Promise<{ path: string; mime: string; bytes: number; sha256: string }> {
  if (!(file instanceof Blob) || file.size === 0) throw new UploadError('Pick a screenshot first');
  if (file.size >= MAX_BYTES) throw new UploadError('Images must be under 10 MB');
  const kind = await kindOf(file);
  if (!kind || kind === 'pdf') throw new UploadError('Only JPEG, PNG or WebP images');
  const sha256 = createHash('sha256')
    .update(new Uint8Array(await file.arrayBuffer()))
    .digest('hex');
  return { path: await store(file, PRIVATE_PAYMENTS_FOLDER, kind), mime: MIME[kind], bytes: file.size, sha256 };
}

const kindOf = async (file: File) => detect(new Uint8Array(await file.slice(0, 12).arrayBuffer()));

/** Write the file under UPLOAD_DIR/<folder>/ with a random name; the path relative to UPLOAD_DIR. */
async function store(file: File, folder: string, kind: Kind): Promise<string> {
  const name = `${randomBytes(16).toString('hex')}.${kind}`;
  // uploads are runtime data, not part of the build: keep the bundler from tracing this folder
  const dir = path.join(/*turbopackIgnore: true*/ env.UPLOAD_DIR, folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(/*turbopackIgnore: true*/ dir, name), new Uint8Array(await file.arrayBuffer()), { flag: 'wx' });
  return `${folder}/${name}`;
}

/**
 * Keep a crew member's photo (JPEG, PNG or WebP) or a copy of one of their documents (those, or a
 * PDF) in the private folder, checked by its first bytes and under 10 MB. Returns the path relative
 * to UPLOAD_DIR ("private/crew/<hex>.pdf") and the media type the bytes say it is.
 */
export async function saveCrewFile(file: File, use: 'photo' | 'document'): Promise<{ path: string; mime: string }> {
  if (file.size >= MAX_BYTES) throw new UploadError(use === 'photo' ? 'Images must be under 10 MB' : 'Files must be under 10 MB');
  const kind = await kindOf(file);
  if (use === 'photo' && (!kind || kind === 'pdf')) throw new UploadError('Only JPEG, PNG or WebP images');
  if (!kind) throw new UploadError('Only JPEG, PNG, WebP or PDF files');
  return { path: await store(file, PRIVATE_CREW_FOLDER, kind), mime: MIME[kind] };
}

/**
 * The stored file a path (relative to UPLOAD_DIR) names, or null if the path could reach outside
 * UPLOAD_DIR. Every part must be plain: no separators, no drive letters, no "%", no leading dot.
 */
export function uploadTarget(segments: string[]): string | null {
  const safe = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
  if (segments.length === 0 || !segments.every((s) => typeof s === 'string' && safe.test(s))) return null;
  const base = path.resolve(env.UPLOAD_DIR);
  const target = path.resolve(base, ...segments);
  const relative = path.relative(base, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return target;
}

/** Delete a stored file. A path outside UPLOAD_DIR, or a file already gone, is left alone. */
export async function deleteUpload(relative: string): Promise<void> {
  const target = uploadTarget(relative.split('/'));
  if (target) await unlink(target).catch(() => {});
}
