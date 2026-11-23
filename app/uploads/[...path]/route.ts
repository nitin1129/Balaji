import { stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '@/lib/env';

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Stored names are hex plus an extension, so every part of a path has to be plain:
// no separators, no drive letters, no "%", no leading dot (which rules out "." and "..").
const SAFE_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

const notFound = () => new Response('Not found', { status: 404 });

/**
 * Serve a stored upload, and nothing outside UPLOAD_DIR. Never anything under private/ (crew photos
 * and copies of their documents): those go only to admins, through /admin/files. The folder is
 * matched in any case, since Windows and macOS disks find PRIVATE/ as private/.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  if (!Array.isArray(segments) || segments.length === 0 || !segments.every((s) => SAFE_SEGMENT.test(s))) {
    return notFound();
  }
  if (segments[0].toLowerCase() === 'private') return notFound();

  const type = TYPES[path.extname(segments[segments.length - 1]).toLowerCase()];
  if (!type) return notFound();

  // belt and braces: whatever the check above let through must still resolve inside UPLOAD_DIR
  const base = path.resolve(env.UPLOAD_DIR);
  const target = path.resolve(base, ...segments);
  const relative = path.relative(base, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return notFound();
  if (relative.split(path.sep)[0].toLowerCase() === 'private') return notFound();

  try {
    if (!(await stat(target)).isFile()) return notFound();
    const body = await readFile(target);
    return new Response(new Uint8Array(body), {
      headers: {
        'Content-Type': type,
        'Content-Length': String(body.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return notFound();
  }
}
