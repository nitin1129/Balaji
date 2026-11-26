import { describe, expect, it } from 'vitest';
import { BOM, csvCell, toCsv } from '@/lib/domain/csv';

describe('csvCell', () => {
  it('opens formulas as text', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+91 98')).toBe(`"'+91 98"`);
    expect(csvCell('-x')).toBe(`"'-x"`);
    expect(csvCell('@me')).toBe(`"'@me"`);
    expect(csvCell('\tx')).toBe(`"'\tx"`);
  });

  it('escapes commas, quotes and new lines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell('plain')).toBe('plain');
  });

  it('keeps numbers as numbers, negatives included', () => {
    expect(csvCell(-125.5)).toBe('-125.5');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(null)).toBe('');
  });
});

describe('toCsv', () => {
  it('starts with the BOM and ends rows with CRLF', () => {
    const out = toCsv(['Name', 'Amount'], [['முருகன்', 1125]]);
    expect(out.startsWith(BOM)).toBe(true);
    expect(out).toBe(`${BOM}Name,Amount\r\nமுருகன்,1125\r\n`);
  });
});
