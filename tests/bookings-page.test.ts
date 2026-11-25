import { describe, expect, it } from 'vitest';
import { pageOf } from '@/components/staff/bookings/href';

describe('pageOf', () => {
  it('reads a whole page number from the address and keeps it within the pages there are', () => {
    expect(pageOf('', 120)).toBe(1);
    expect(pageOf('2', 120)).toBe(2);
    expect(pageOf('2.7', 120)).toBe(2);
    expect(pageOf('99', 120)).toBe(3);
    expect(pageOf('-4', 120)).toBe(1);
    expect(pageOf('abc', 120)).toBe(1);
    expect(pageOf('5', 0)).toBe(1);
  });
});
