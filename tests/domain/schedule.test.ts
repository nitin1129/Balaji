import { describe, expect, it } from 'vitest';
import { describeDays, expandSchedule, formatClock } from '@/lib/domain/schedule';

const iso = (ds: Date[]) => ds.map((d) => d.toISOString());

describe('expandSchedule', () => {
  it('turns IST wall time into UTC instants, one per day', () => {
    expect(iso(expandSchedule({ departTime: '21:30', weekdays: 127, dateFrom: '2026-11-20', dateTo: '2026-11-21' })))
      .toEqual(['2026-11-20T16:00:00.000Z', '2026-11-21T16:00:00.000Z']);
  });
  it('skips days not in the weekday mask', () => {
    // 2026-11-20 is a Friday; Fri=32, Sun=1
    expect(iso(expandSchedule({ departTime: '10:00', weekdays: 32 | 1, dateFrom: '2026-11-20', dateTo: '2026-11-29' })))
      .toEqual(['2026-11-20T04:30:00.000Z', '2026-11-22T04:30:00.000Z', '2026-11-27T04:30:00.000Z', '2026-11-29T04:30:00.000Z']);
  });
  it('uses the IST date, so an early departure lands on the previous UTC day', () => {
    expect(iso(expandSchedule({ departTime: '00:15', weekdays: 127, dateFrom: '2026-11-21', dateTo: '2026-11-21' })))
      .toEqual(['2026-11-20T18:45:00.000Z']);
  });
  it('is empty when the range is backwards or no weekday matches', () => {
    expect(expandSchedule({ departTime: '10:00', weekdays: 127, dateFrom: '2026-11-22', dateTo: '2026-11-21' })).toEqual([]);
    expect(expandSchedule({ departTime: '10:00', weekdays: 0, dateFrom: '2026-11-20', dateTo: '2026-11-25' })).toEqual([]);
  });
  it('crosses month and year ends', () => {
    expect(iso(expandSchedule({ departTime: '12:00', weekdays: 127, dateFrom: '2026-12-31', dateTo: '2027-01-01' })))
      .toEqual(['2026-12-31T06:30:00.000Z', '2027-01-01T06:30:00.000Z']);
  });
  it('rejects a malformed time', () => {
    expect(() => expandSchedule({ departTime: '9pm', weekdays: 127, dateFrom: '2026-11-20', dateTo: '2026-11-20' })).toThrow();
  });
});

describe('describeDays', () => {
  it('says the usual patterns the way people do', () => {
    expect(describeDays(127)).toBe('Every day');
    expect(describeDays(126)).toBe('Mon to Sat');
    expect(describeDays(2 | 4 | 8 | 16 | 32)).toBe('Mon to Fri');
    expect(describeDays(1 | 64)).toBe('Sat and Sun');
    expect(describeDays(2 | 8 | 32)).toBe('Mon, Wed and Fri');
    expect(describeDays(16)).toBe('Thu');
    expect(describeDays(0)).toBe('No days');
  });
});

describe('formatClock', () => {
  it('reads a 24-hour HH:MM as a 12-hour time', () => {
    expect(formatClock('21:30')).toBe('9:30 PM');
    expect(formatClock('00:15')).toBe('12:15 AM');
    expect(formatClock('12:00')).toBe('12:00 PM');
    expect(formatClock('07:05')).toBe('7:05 AM');
    expect(formatClock('bad')).toBe('bad');
  });
});
