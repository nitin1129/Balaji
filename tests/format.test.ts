import { describe, expect, it } from 'vitest';
import { formatIstDate, formatIstTime, formatRupees, istDateKey } from '@/lib/format';

describe('formatRupees', () => {
  it('shows paise as rupees with Indian digit grouping', () => {
    expect(formatRupees(125000)).toBe('₹1,250');
    expect(formatRupees(12345600)).toBe('₹1,23,456');
    expect(formatRupees(0)).toBe('₹0');
  });
});

describe('Asia/Kolkata times', () => {
  it('formats the time as 12-hour with an upper-case PM', () => {
    expect(formatIstTime(new Date('2026-11-20T16:00:00Z'))).toBe('9:30 PM');
    expect(formatIstTime(new Date('2026-11-20T04:00:00Z'))).toBe('9:30 AM');
  });

  it('formats the date as weekday, day and month', () => {
    expect(formatIstDate(new Date('2026-11-20T16:00:00Z'))).toBe('Fri, 20 Nov');
  });

  it('keys a date by its India calendar day, not its UTC day', () => {
    expect(istDateKey(new Date('2026-11-20T19:00:00Z'))).toBe('2026-11-21'); // 00:30 IST next day
    expect(istDateKey(new Date('2026-11-20T16:00:00Z'))).toBe('2026-11-20');
  });
});
