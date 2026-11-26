import { describe, expect, it } from 'vitest';
import { qrSvg } from '@/lib/server/qr';

describe('qrSvg', () => {
  it('draws an svg with a title for screen readers', () => {
    const svg = qrSvg('x');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toMatch(/<title>[^<]+<\/title>/);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('viewBox="0 0 ');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('takes its own title, escaped, and a quiet zone', () => {
    const svg = qrSvg('http://localhost:3000/t/AbCdEfGhIjKlMnOpQrStUv', { title: 'Ticket <BR-23> & co', margin: 2 });
    expect(svg).toContain('<title>Ticket &lt;BR-23&gt; &amp; co</title>');
    expect(svg).toContain('aria-label="Ticket &lt;BR-23&gt; &amp; co"');
    // a ticket link makes a version 3 or 4 code: 29 or 33 modules, plus 2 + 2 of margin
    const size = Number(/viewBox="0 0 (\d+) /.exec(svg)![1]);
    expect([33, 37]).toContain(size);
  });

  it('is the same for the same text, and different for different text', () => {
    expect(qrSvg('BR-ABC234')).toBe(qrSvg('BR-ABC234'));
    expect(qrSvg('a')).not.toBe(qrSvg('b'));
  });
});
