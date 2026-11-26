/* CSV for the report downloads: UTF-8 with a byte order mark (Excel then reads Tamil names right),
   CRLF line ends, and a guard against formula injection: a text cell starting with =, +, -, @, a tab
   or a carriage return is opened as text by prefixing a ' (and quoting it). Numbers are written as
   they are, so a negative amount stays a number. */

export const BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

/** One cell, escaped and guarded. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  let s = v instanceof Date ? v.toISOString() : String(v);
  let quote = NEEDS_QUOTES.test(s);
  if (FORMULA_START.test(s)) {
    s = `'${s}`;
    quote = true;
  }
  return quote ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A whole file: the BOM, the header row, then each row. */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

/** Paise as rupees with two decimals for a spreadsheet: 112550 -> 1125.5. */
export function rupeesCell(paise: number): number {
  return Math.round(paise) / 100;
}
