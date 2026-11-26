import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// a real 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x1a, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(16)]);
// the smallest file that is a PDF by its first bytes
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

let root: string;
let uploadDir: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'busradio-uploads-'));
  uploadDir = path.join(root, 'uploads');
  fs.mkdirSync(uploadDir);
  vi.stubEnv('DATABASE_URL', 'x');
  vi.stubEnv('AUTH_SECRET', 'x');
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('UPLOAD_DIR', uploadDir);
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

const file = (bytes: Buffer | string, name: string, type = '') => new File([new Uint8Array(Buffer.from(bytes))], name, { type });

describe('saveImage', () => {
  it('saves a real PNG under a random name and returns a path relative to UPLOAD_DIR', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    const { path: saved } = await saveImage(file(PNG, 'bus.png', 'image/png'), 'bus-photos');
    expect(saved).toMatch(/^bus-photos\/[0-9a-f]{32}\.png$/);
    expect(fs.readFileSync(path.join(uploadDir, saved)).equals(PNG)).toBe(true);
  });

  it('takes the extension from what the bytes are, not from the file name', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    const a = await saveImage(file(JPEG, 'photo.png'), 'private/payments');
    const b = await saveImage(file(WEBP, 'photo.jpg'), 'private/payments');
    expect(a.path).toMatch(/^private\/payments\/[0-9a-f]{32}\.jpg$/);
    expect(b.path).toMatch(/^private\/payments\/[0-9a-f]{32}\.webp$/);
  });

  it('gives two uploads of the same file different names', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    const a = await saveImage(file(PNG, 'a.png'), 'bus-photos');
    const b = await saveImage(file(PNG, 'a.png'), 'bus-photos');
    expect(a.path).not.toBe(b.path);
  });

  it('creates the folder when it is missing', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    expect(fs.existsSync(path.join(uploadDir, 'private', 'payments'))).toBe(false);
    await saveImage(file(PNG, 'a.png'), 'private/payments');
    expect(fs.existsSync(path.join(uploadDir, 'private', 'payments'))).toBe(true);
  });

  it('refuses a text file named x.jpg', async () => {
    const { saveImage, UploadError } = await import('@/lib/server/uploads');
    const p = saveImage(file('not an image at all', 'x.jpg', 'image/jpeg'), 'bus-photos');
    await expect(p).rejects.toBeInstanceOf(UploadError);
    await expect(p).rejects.toThrow('Only JPEG, PNG or WebP images');
    expect(fs.existsSync(path.join(uploadDir, 'bus-photos'))).toBe(false);
  });

  it('refuses an empty file and a RIFF file that is not WebP', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    await expect(saveImage(file('', 'e.png'), 'bus-photos')).rejects.toThrow('Only JPEG, PNG or WebP images');
    await expect(saveImage(file('RIFF\0\0\0\0WAVEfmt ', 'a.webp'), 'bus-photos')).rejects.toThrow(
      'Only JPEG, PNG or WebP images',
    );
  });

  it('refuses a 12 MB file', async () => {
    const { saveImage, UploadError } = await import('@/lib/server/uploads');
    const big = Buffer.concat([PNG, Buffer.alloc(12 * 1024 * 1024)]);
    const p = saveImage(file(big, 'big.png', 'image/png'), 'bus-photos');
    await expect(p).rejects.toBeInstanceOf(UploadError);
    await expect(p).rejects.toThrow('Images must be under 10 MB');
  });

  it('checks the size before reading the file into memory', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    const big = file(PNG, 'big.png');
    Object.defineProperty(big, 'size', { value: 50 * 1024 * 1024 });
    const read = vi.spyOn(big, 'arrayBuffer');
    const slice = vi.spyOn(big, 'slice');
    await expect(saveImage(big, 'bus-photos')).rejects.toThrow('Images must be under 10 MB');
    expect(read).not.toHaveBeenCalled();
    expect(slice).not.toHaveBeenCalled();
  });
});

describe('saveCrewFile', () => {
  it('saves a PDF document under private/crew with a random name', async () => {
    const { saveCrewFile } = await import('@/lib/server/uploads');
    const saved = await saveCrewFile(file(PDF, 'licence.pdf', 'application/pdf'), 'document');
    expect(saved.path).toMatch(/^private\/crew\/[0-9a-f]{32}\.pdf$/);
    expect(saved.mime).toBe('application/pdf');
    expect(fs.readFileSync(path.join(uploadDir, saved.path)).equals(PDF)).toBe(true);
  });

  it('saves images as documents and as photos, typed by their bytes', async () => {
    const { saveCrewFile } = await import('@/lib/server/uploads');
    await expect(saveCrewFile(file(PNG, 'front.pdf'), 'document')).resolves.toMatchObject({ mime: 'image/png' });
    const photo = await saveCrewFile(file(JPEG, 'me.png'), 'photo');
    expect(photo).toMatchObject({ mime: 'image/jpeg' });
    expect(photo.path).toMatch(/^private\/crew\/[0-9a-f]{32}\.jpg$/);
  });

  it('refuses a text file named .pdf, and a PDF as a photo', async () => {
    const { saveCrewFile, UploadError } = await import('@/lib/server/uploads');
    const p = saveCrewFile(file('just some words', 'licence.pdf', 'application/pdf'), 'document');
    await expect(p).rejects.toBeInstanceOf(UploadError);
    await expect(p).rejects.toThrow('Only JPEG, PNG, WebP or PDF files');
    await expect(saveCrewFile(file(PDF, 'me.pdf'), 'photo')).rejects.toThrow('Only JPEG, PNG or WebP images');
    expect(fs.existsSync(path.join(uploadDir, 'private'))).toBe(false);
  });

  it('refuses a document of 10 MB or more before reading it', async () => {
    const { saveCrewFile } = await import('@/lib/server/uploads');
    const big = file(PDF, 'big.pdf');
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 });
    const read = vi.spyOn(big, 'arrayBuffer');
    await expect(saveCrewFile(big, 'document')).rejects.toThrow('Files must be under 10 MB');
    expect(read).not.toHaveBeenCalled();
  });

  it('deletes a saved file, and never anything outside UPLOAD_DIR', async () => {
    const { saveCrewFile, deleteUpload } = await import('@/lib/server/uploads');
    const saved = await saveCrewFile(file(PDF, 'a.pdf'), 'document');
    await deleteUpload(saved.path);
    expect(fs.existsSync(path.join(uploadDir, saved.path))).toBe(false);
    fs.writeFileSync(path.join(root, 'keep.txt'), 'keep');
    await deleteUpload('../keep.txt');
    await deleteUpload('private/crew/not-there.pdf');
    expect(fs.existsSync(path.join(root, 'keep.txt'))).toBe(true);
  });
});

describe('GET /uploads/[...path]', () => {
  const call = async (segments: string[]) => {
    const { GET } = await import('@/app/uploads/[...path]/route');
    return GET(new Request('http://localhost:3000/uploads/x'), { params: Promise.resolve({ path: segments }) });
  };

  it('serves a saved file with its content type and a long cache', async () => {
    const { saveImage } = await import('@/lib/server/uploads');
    const { path: saved } = await saveImage(file(PNG, 'a.png'), 'bus-photos');
    const res = await call(saved.split('/'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it('uses the right content type for jpg, jpeg and webp', async () => {
    fs.mkdirSync(path.join(uploadDir, 'bus-photos'));
    const cases = [
      ['a.jpg', 'image/jpeg'],
      ['b.jpeg', 'image/jpeg'],
      ['c.webp', 'image/webp'],
    ];
    for (const [name, type] of cases) {
      fs.writeFileSync(path.join(uploadDir, 'bus-photos', name), 'x');
      const res = await call(['bus-photos', name]);
      expect(res.headers.get('content-type')).toBe(type);
    }
  });

  it('answers 404 for a file that is not there', async () => {
    const res = await call(['bus-photos', 'nope.png']);
    expect(res.status).toBe(404);
  });

  it('refuses a ../etc path', async () => {
    fs.writeFileSync(path.join(root, 'secret.png'), 'secret');
    const attempts = [['..', 'etc'], ['..', 'secret.png'], ['bus-photos', '..', '..', 'secret.png']];
    for (const segs of attempts) {
      const res = await call(segs);
      expect([400, 404]).toContain(res.status);
      expect(await res.text()).not.toContain('secret');
    }
  });

  it('refuses absolute, backslash, encoded and empty segments', async () => {
    fs.writeFileSync(path.join(root, 'secret.png'), 'secret');
    const bad: string[][] = [
      ['', 'secret.png'],
      ['C:', 'secret.png'],
      ['..\\secret.png'],
      ['bus-photos\\..\\..\\secret.png'],
      ['..%2fsecret.png'],
      ['%2e%2e', 'secret.png'],
      ['../secret.png'],
      ['.', 'secret.png'],
      ['a\0b.png'],
      [],
    ];
    for (const segs of bad) {
      const res = await call(segs);
      expect([400, 404], JSON.stringify(segs)).toContain(res.status);
      expect(await res.text()).not.toContain('secret');
    }
  });

  it('only serves jpg, jpeg, png and webp', async () => {
    fs.writeFileSync(path.join(uploadDir, 'notes.txt'), 'hello');
    fs.writeFileSync(path.join(uploadDir, 'page.html'), '<script>1</script>');
    expect((await call(['notes.txt'])).status).toBe(404);
    expect((await call(['page.html'])).status).toBe(404);
  });

  it('never serves the private folder, however it is written', async () => {
    const { saveCrewFile } = await import('@/lib/server/uploads');
    const photo = await saveCrewFile(file(PNG, 'me.png'), 'photo');
    const [, crewDir, name] = photo.path.split('/');
    for (const top of ['private', 'PRIVATE', 'Private']) {
      const res = await call([top, crewDir, name]);
      expect(res.status, top).toBe(404);
      expect(res.headers.get('content-type')).not.toBe('image/png');
    }
  });

  it('does not serve a directory', async () => {
    fs.mkdirSync(path.join(uploadDir, 'folder.png'));
    expect((await call(['folder.png'])).status).toBe(404);
  });
});

describe('savePaymentScreenshot', () => {
  it('keeps a screenshot in the private payments folder with its SHA-256', async () => {
    const { savePaymentScreenshot } = await import('@/lib/server/uploads');
    const { createHash } = await import('node:crypto');
    const saved = await savePaymentScreenshot(file(PNG, 'pay.png', 'image/png'));
    expect(saved.path).toMatch(/^private\/payments\/[0-9a-f]{32}\.png$/);
    expect(saved.mime).toBe('image/png');
    expect(saved.bytes).toBe(PNG.length);
    expect(saved.sha256).toBe(createHash('sha256').update(PNG).digest('hex'));
    expect(fs.readFileSync(path.join(uploadDir, saved.path)).equals(PNG)).toBe(true);
  });

  it('gives the same hash to the same bytes sent twice, under two names', async () => {
    const { savePaymentScreenshot } = await import('@/lib/server/uploads');
    const a = await savePaymentScreenshot(file(JPEG, 'a.jpg'));
    const b = await savePaymentScreenshot(file(JPEG, 'b.jpg'));
    expect(a.sha256).toBe(b.sha256);
    expect(a.path).not.toBe(b.path);
  });

  it('refuses HTML named .jpg, a PDF, and 10 MB', async () => {
    const { savePaymentScreenshot } = await import('@/lib/server/uploads');
    await expect(savePaymentScreenshot(file('<html><script>alert(1)</script></html>', 'pay.jpg', 'image/jpeg'))).rejects.toThrow('Only JPEG, PNG or WebP images');
    await expect(savePaymentScreenshot(file(PDF, 'pay.pdf'))).rejects.toThrow('Only JPEG, PNG or WebP images');
    const big = new File([new Uint8Array(10 * 1024 * 1024)], 'big.png');
    await expect(savePaymentScreenshot(big)).rejects.toThrow('Images must be under 10 MB');
    expect(fs.existsSync(path.join(uploadDir, 'private', 'payments'))).toBe(false);
  });
});
