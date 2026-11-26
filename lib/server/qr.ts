import qrcode from 'qrcode-generator';

/* A QR code as an inline SVG, drawn on the server: one path of dark squares on a white field with a
   quiet zone, crisp at any size, and named for screen readers. The ticket page uses it for the ticket
   link; step 7 reuses it for the UPI payment code. */

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * The QR code for `text` (error correction M: a scuffed phone screen still scans). `margin` is the
 * quiet zone in modules (4, the standard, unless given). One unit per module: size it with CSS.
 */
export function qrSvg(text: string, opts: { margin?: number; title?: string } = {}): string {
  const margin = Number.isInteger(opts.margin) && opts.margin! >= 0 ? opts.margin! : 4;
  const title = escapeXml(opts.title?.trim() || 'QR code');
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const size = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${title}" shape-rendering="crispEdges">` +
    `<title>${title}</title>` +
    `<rect width="${size}" height="${size}" fill="#fff"/>` +
    `<path d="${d}" fill="#1c1410"/>` +
    `</svg>`
  );
}
