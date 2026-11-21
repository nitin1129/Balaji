import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '@/lib/env';

export type UploadFolder = 'bus-photos' | 'payments';

/** A refusal the person who uploaded can be shown as it is. */
export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

const MAX_BYTES = 10 * 1024 * 1024;

type Kind = 'jpg' | 'png' | 'webp';

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);

/** What the first bytes say the file is. The name and the browser's type are never trusted. */
function detect(head: Uint8Array): Kind | null {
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

  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const kind = detect(head);
  if (!kind) throw new UploadError('Only JPEG, PNG or WebP images');

  const name = `${randomBytes(16).toString('hex')}.${kind}`;
  const dir = path.join(env.UPLOAD_DIR, folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), new Uint8Array(await file.arrayBuffer()), { flag: 'wx' });
  return { path: `${folder}/${name}` };
}
