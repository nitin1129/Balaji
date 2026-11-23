import { describe, expect, it } from 'vitest';
import { applySurcharge, describeSurcharge, fareFor, fillRest, seatClassOf, type FareRow, type Surcharge } from '@/lib/domain/fares';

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
  it('never scales a fare below 10 rupees', () => {
    // 800 rupees x 2/480 of the time = 3.33 -> would round to 0
    const s = [
      { seq: 0, minutesFromStart: 0 },
      { seq: 1, minutesFromStart: 2 },
      { seq: 2, minutesFromStart: 480 },
    ];
    expect(fareFor(rows, s, 0, 1, 'seater')).toBe(1000);
  });
});

/** The rows as "from-to-class: rupees", sorted, for easy reading. */
const shown = (list: FareRow[]) => list.map((r) => `${r.fromSeq}-${r.toSeq}-${r.seatClass}: ${r.amountPaise / 100}`).sort();

describe('fillRest', () => {
  it('fills every other part of the route in proportion to its time, from the full-route fare', () => {
    expect(shown(fillRest(stops, rows))).toEqual(['0-1-seater: 500', '0-2-seater: 800', '1-2-seater: 300']);
  });
  it('rounds to the nearest 10 rupees, never below 10', () => {
    const s = [
      { seq: 0, minutesFromStart: 0 },
      { seq: 1, minutesFromStart: 2 },
      { seq: 2, minutesFromStart: 100 },
      { seq: 3, minutesFromStart: 300 },
    ];
    const r: FareRow[] = [{ fromSeq: 0, toSeq: 3, seatClass: 'seater', amountPaise: 100000 }];
    const out = fillRest(s, r);
    const at = (f: number, t: number) => out.find((x) => x.fromSeq === f && x.toSeq === t)?.amountPaise;
    expect(at(0, 1)).toBe(1000); // 6.67 rupees -> 10, the least
    expect(at(0, 2)).toBe(33000); // 333.33 -> 330
    expect(at(1, 2)).toBe(33000); // 326.67 -> 330
    expect(at(2, 3)).toBe(67000); // 666.67 -> 670
  });
  it('keeps every typed cell as typed', () => {
    const typed: FareRow[] = [...rows, { fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 45000 }];
    expect(shown(fillRest(stops, typed))).toEqual(['0-1-seater: 450', '0-2-seater: 800', '1-2-seater: 300']);
  });
  it('fills each class from its own full-route fare and leaves a class without one empty', () => {
    const typed: FareRow[] = [...rows, { fromSeq: 0, toSeq: 2, seatClass: 'sleeper_lower', amountPaise: 120000 }, { fromSeq: 1, toSeq: 2, seatClass: 'sleeper_upper', amountPaise: 50000 }];
    expect(shown(fillRest(stops, typed))).toEqual([
      '0-1-seater: 500',
      '0-1-sleeper_lower: 750',
      '0-2-seater: 800',
      '0-2-sleeper_lower: 1200',
      '1-2-seater: 300',
      '1-2-sleeper_lower: 450',
      '1-2-sleeper_upper: 500',
    ]);
  });
  it('fills nothing with no full-route fare, or fewer than two stops', () => {
    expect(fillRest(stops, [])).toEqual([]);
    expect(fillRest([{ seq: 0, minutesFromStart: 0 }], [])).toEqual([]);
  });
  it('leaves a part blank when its two stops are at the same time from the start', () => {
    // Chennai (0) -> Tambaram (40) -> Chengalpattu (40): no travel time between the last two
    const s = [
      { seq: 0, minutesFromStart: 0 },
      { seq: 1, minutesFromStart: 40 },
      { seq: 2, minutesFromStart: 40 },
    ];
    const out = fillRest(s, [{ fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 20000 }]);
    expect(shown(out)).toEqual(['0-1-seater: 200', '0-2-seater: 200']);
    expect(out.some((r) => r.fromSeq === 1 && r.toSeq === 2)).toBe(false);
  });
});

describe('describeSurcharge', () => {
  const rule = { percent: 20, dateFrom: null, dateTo: null, weekdays: null, routeName: null, busCode: null };
  it('says the dates, shortly when they share a month or year', () => {
    expect(describeSurcharge({ ...rule, dateFrom: '2027-01-13', dateTo: '2027-01-16' })).toBe('+20% on 13 to 16 Jan 2027');
    expect(describeSurcharge({ ...rule, dateFrom: '2027-01-13', dateTo: '2027-01-13' })).toBe('+20% on 13 Jan 2027');
    expect(describeSurcharge({ ...rule, dateFrom: '2027-01-30', dateTo: '2027-02-02' })).toBe('+20% on 30 Jan to 2 Feb 2027');
    expect(describeSurcharge({ ...rule, dateFrom: '2026-12-31', dateTo: '2027-01-01' })).toBe('+20% on 31 Dec 2026 to 1 Jan 2027');
  });
  it('says an open-ended date range', () => {
    expect(describeSurcharge({ ...rule, dateFrom: '2027-01-13' })).toBe('+20% from 13 Jan 2027');
    expect(describeSurcharge({ ...rule, dateTo: '2027-01-16' })).toBe('+20% until 16 Jan 2027');
  });
  it('says the weekdays, Monday first, and a run of three or more as a span', () => {
    expect(describeSurcharge({ ...rule, percent: 10, weekdays: 1 | 64, routeName: 'Chennai to Madurai' })).toBe(
      '+10% every Saturday and Sunday on Chennai to Madurai',
    );
    expect(describeSurcharge({ ...rule, weekdays: 32 })).toBe('+20% every Friday');
    expect(describeSurcharge({ ...rule, weekdays: 2 | 8 | 32 })).toBe('+20% every Monday, Wednesday and Friday');
    expect(describeSurcharge({ ...rule, weekdays: 2 | 4 | 8 | 16 | 32 })).toBe('+20% every Monday to Friday');
    expect(describeSurcharge({ ...rule, weekdays: 127 })).toBe('+20% every day');
  });
  it('joins dates, weekdays, route and bus into one sentence', () => {
    expect(
      describeSurcharge({ percent: 15, dateFrom: '2027-01-01', dateTo: '2027-03-31', weekdays: 32, routeName: 'Chennai to Madurai', busCode: 'bus_101' }),
    ).toBe('+15% every Friday from 1 Jan to 31 Mar 2027 on Chennai to Madurai, bus_101 only');
    expect(describeSurcharge({ ...rule, busCode: 'bus_101' })).toBe('+20% every day on bus_101');
    expect(describeSurcharge({ ...rule, weekdays: 64, dateFrom: '2027-01-13', dateTo: '2027-01-13' })).toBe('+20% every Saturday on 13 Jan 2027');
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
