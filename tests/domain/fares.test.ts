import { describe, expect, it } from 'vitest';
import { applySurcharge, fareFor, seatClassOf, type FareRow, type Surcharge } from '@/lib/domain/fares';

const stops = [
  { seq: 0, minutesFromStart: 0 },
  { seq: 1, minutesFromStart: 300 },
  { seq: 2, minutesFromStart: 480 },
];
const rows: FareRow[] = [{ fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 80000 }];

describe('seatClassOf', () => {
  it('maps kind and deck to a class: seats are seater, berths by their deck', () => {
    expect(seatClassOf({ kind: 'seater', deck: 'lower' })).toBe('seater');
    expect(seatClassOf({ kind: 'sleeper', deck: 'lower' })).toBe('sleeper_lower');
    expect(seatClassOf({ kind: 'sleeper', deck: 'upper' })).toBe('sleeper_upper');
  });
});

describe('fareFor', () => {
  it('uses the full-route row as is', () => {
    expect(fareFor(rows, stops, 0, 2, 'seater')).toBe(80000);
  });
  it('scales the full-route row by travel time', () => {
    expect(fareFor(rows, stops, 0, 1, 'seater')).toBe(50000); // 800 x 300/480 = 500
    expect(fareFor(rows, stops, 1, 2, 'seater')).toBe(30000);
  });
  it('lets an exact row win', () => {
    const withExact = [...rows, { fromSeq: 0, toSeq: 1, seatClass: 'seater' as const, amountPaise: 45000 }];
    expect(fareFor(withExact, stops, 0, 1, 'seater')).toBe(45000);
  });
  it('returns null for a backwards or empty trip, a missing stop, or a missing class', () => {
    expect(fareFor(rows, stops, 2, 1, 'seater')).toBeNull();
    expect(fareFor(rows, stops, 1, 1, 'seater')).toBeNull();
    expect(fareFor(rows, stops, 0, 2, 'sleeper_upper')).toBeNull();
    expect(fareFor(rows, stops, 0, 7, 'seater')).toBeNull();
  });
  it('returns null when there is no full-route row to scale from', () => {
    const partial: FareRow[] = [{ fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 45000 }];
    expect(fareFor(partial, stops, 1, 2, 'seater')).toBeNull();
  });
  it('rounds a scaled fare to the nearest 10 rupees', () => {
    // 1000 rupees x 1/3 of the time = 333.33 -> 330
    const r: FareRow[] = [{ fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 100000 }];
    const s = [
      { seq: 0, minutesFromStart: 0 },
      { seq: 1, minutesFromStart: 100 },
      { seq: 2, minutesFromStart: 300 },
    ];
    expect(fareFor(r, s, 0, 1, 'seater')).toBe(33000);
  });
});

const fest: Surcharge = { id: 1, percent: 20, dateFrom: '2026-11-01', dateTo: '2026-11-03', weekdays: null, routeId: null, busId: null, isActive: true };
const wkend: Surcharge = { id: 2, percent: 10, dateFrom: null, dateTo: null, weekdays: 1 | 64, routeId: null, busId: null, isActive: true };

describe('applySurcharge', () => {
  const ctx = (istDate: string) => ({ istDate, routeId: 1, busId: 1 });
  it('takes the highest applicable percent, not the sum', () => {
    expect(applySurcharge(80000, [fest, wkend], ctx('2026-11-01'))).toEqual({ amountPaise: 96000, percent: 20, ruleId: 1 }); // Sunday
  });
  it('applies a weekday rule on its days', () => {
    expect(applySurcharge(80000, [fest, wkend], ctx('2026-11-07'))).toEqual({ amountPaise: 88000, percent: 10, ruleId: 2 }); // Saturday
  });
  it('leaves the fare alone when nothing applies', () => {
    expect(applySurcharge(80000, [fest, wkend], ctx('2026-11-04'))).toEqual({ amountPaise: 80000, percent: 0, ruleId: null });
  });
  it('honours the bus limit', () => {
    expect(applySurcharge(80000, [{ ...fest, busId: 9 }], ctx('2026-11-02')).percent).toBe(0);
  });
  it('honours the route limit', () => {
    expect(applySurcharge(80000, [{ ...fest, routeId: 5 }], ctx('2026-11-02')).percent).toBe(0);
    expect(applySurcharge(80000, [{ ...fest, routeId: 1 }], ctx('2026-11-02')).percent).toBe(20);
  });
  it('ignores inactive rules', () => {
    expect(applySurcharge(80000, [{ ...fest, isActive: false }], ctx('2026-11-02')).percent).toBe(0);
  });
  it('treats date bounds as inclusive and null as open', () => {
    expect(applySurcharge(80000, [fest], ctx('2026-11-03')).percent).toBe(20);
    expect(applySurcharge(80000, [fest], ctx('2026-10-31')).percent).toBe(0);
    expect(applySurcharge(80000, [{ ...fest, dateTo: null }], ctx('2027-01-01')).percent).toBe(20);
  });
  it('rounds to the nearest rupee', () => {
    // 45050 paise + 10% = 49555 -> 49600
    expect(applySurcharge(45050, [wkend], ctx('2026-11-07')).amountPaise).toBe(49600);
  });
  it('breaks a tie by the lowest rule id', () => {
    const a = { ...wkend, id: 8, percent: 15 };
    const b = { ...wkend, id: 3, percent: 15 };
    expect(applySurcharge(10000, [a, b], ctx('2026-11-07')).ruleId).toBe(3);
  });
});
