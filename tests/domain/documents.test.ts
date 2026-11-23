import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_TYPES,
  addDays,
  daysBetween,
  documentStatus,
  documentTitle,
  documentTypesFor,
  expiryText,
  formatDateKey,
  isDateKey,
  maskAadhaar,
  worstStatus,
} from '@/lib/domain/documents';

const TODAY = '2026-11-23';

describe('documentStatus', () => {
  it('says expired for a date that has passed, even yesterday', () => {
    expect(documentStatus('2026-11-22', TODAY)).toEqual({ status: 'expired', days: -1 });
    expect(documentStatus('2025-01-01', TODAY).status).toBe('expired');
  });

  it('says soon from today up to 30 days out, and ok from 31', () => {
    expect(documentStatus(TODAY, TODAY)).toEqual({ status: 'soon', days: 0 });
    expect(documentStatus(addDays(TODAY, 30), TODAY)).toEqual({ status: 'soon', days: 30 });
    expect(documentStatus(addDays(TODAY, 31), TODAY)).toEqual({ status: 'ok', days: 31 });
  });

  it('says none when there is no expiry date', () => {
    expect(documentStatus(null, TODAY)).toEqual({ status: 'none', days: null });
    expect(documentStatus('', TODAY)).toEqual({ status: 'none', days: null });
  });

  it('counts calendar days across months and a leap day', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(addDays('2026-11-23', 30)).toBe('2026-12-23');
  });
});

describe('worstStatus', () => {
  it('picks expired over soon over ok over none, and the nearest date within the same status', () => {
    const ok = documentStatus('2027-06-01', TODAY);
    const soon = documentStatus('2026-12-01', TODAY);
    const sooner = documentStatus('2026-11-25', TODAY);
    const expired = documentStatus('2026-10-01', TODAY);
    const none = documentStatus(null, TODAY);
    expect(worstStatus([ok, none, soon])).toEqual(soon);
    expect(worstStatus([soon, sooner, ok])).toEqual(sooner);
    expect(worstStatus([ok, expired, soon])).toEqual(expired);
    expect(worstStatus([none, ok])).toEqual(ok);
    expect(worstStatus([])).toEqual({ status: 'none', days: null });
  });
});

describe('maskAadhaar', () => {
  it('shows only the last four digits, in groups of four', () => {
    expect(maskAadhaar('123412341234')).toBe('XXXX XXXX 1234');
    expect(maskAadhaar('1234 5678 9012')).toBe('XXXX XXXX 9012');
    expect(maskAadhaar(null)).toBe('');
    expect(maskAadhaar('12')).toBe('XXXX XXXX XXXX');
  });
});

describe('document types', () => {
  it('offers the licence and badge to drivers only', () => {
    expect(DOCUMENT_TYPES).toEqual(['licence', 'badge', 'aadhaar', 'police', 'medical', 'address', 'other']);
    expect(documentTypesFor('driver')).toEqual(DOCUMENT_TYPES);
    expect(documentTypesFor('cleaner')).toEqual(['aadhaar', 'police', 'medical', 'address', 'other']);
  });

  it('names each type, and an other document by its label', () => {
    expect(documentTitle('licence')).toBe('Driving licence');
    expect(documentTitle('badge')).toBe('PSV badge');
    expect(documentTitle('police')).toBe('Police verification');
    expect(documentTitle('other', 'Bank passbook')).toBe('Bank passbook');
    expect(documentTitle('other', null)).toBe('Other document');
  });
});

describe('dates', () => {
  it('reads and writes calendar days', () => {
    expect(isDateKey('2026-11-23')).toBe(true);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('23/11/2026')).toBe(false);
    expect(formatDateKey('2027-03-05')).toBe('5 Mar 2027');
  });

  it('says when a document runs out in words', () => {
    expect(expiryText(documentStatus('2026-11-20', TODAY), '2026-11-20')).toBe('Expired on 20 Nov 2026');
    expect(expiryText(documentStatus(TODAY, TODAY), TODAY)).toBe('Expires today');
    expect(expiryText(documentStatus('2026-11-24', TODAY), '2026-11-24')).toBe('Expires tomorrow');
    expect(expiryText(documentStatus('2026-12-05', TODAY), '2026-12-05')).toBe('Expires in 12 days');
    expect(expiryText(documentStatus('2027-06-01', TODAY), '2027-06-01')).toBe('Valid till 1 Jun 2027');
    expect(expiryText(documentStatus(null, TODAY), null)).toBe('No expiry date');
  });
});
