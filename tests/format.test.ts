import { describe, expect, it } from 'vitest';
import { formatIstDate, formatIstTime, formatRupees, formatTimeAgo, initials, istDateKey } from '@/lib/format';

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

describe('formatTimeAgo', () => {
  const now = new Date('2026-11-21T06:30:00Z');
  const ago = (ms: number) => formatTimeAgo(new Date(now.getTime() - ms), now);

  it('says how long ago, in short plain words', () => {
    expect(ago(20_000)).toBe('just now');
    expect(ago(12 * 60_000)).toBe('12 min ago');
    expect(ago(3 * 3_600_000)).toBe('3 h ago');
  });

  it('names yesterday, then the India date for anything older', () => {
    expect(ago(26 * 3_600_000)).toBe('yesterday');
    expect(ago(5 * 24 * 3_600_000)).toBe('Mon, 16 Nov');
  });

  it('treats a time slightly in the future (clock skew) as just now', () => {
    expect(ago(-5_000)).toBe('just now');
  });
});

describe('initials', () => {
  it('takes the first and last word, or the first two letters of one word', () => {
    expect(initials('Dev Admin')).toBe('DA');
    expect(initials('  ravi  kumar reddy ')).toBe('RR');
    expect(initials('Meena')).toBe('ME');
    expect(initials('')).toBe('?');
  });
});
