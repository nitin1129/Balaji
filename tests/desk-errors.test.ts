import { describe, expect, it } from 'vitest';
import { routeErrors } from '@/components/staff/desk/errors';

describe('routeErrors', () => {
  it('puts a refusal that names a picked seat on that seat’s row, and reads the map again', () => {
    expect(routeErrors({ seats: 'S1 was just taken for part of that trip. Pick another seat.' }, 'form', ['S1', 'S12'])).toEqual({
      errors: { 'seat.S1': 'S1 was just taken for part of that trip. Pick another seat.' },
      refresh: true,
    });
    expect(routeErrors({ seats: 'S12 changed while you were picking. Pick again.' }, 'form', ['S1', 'S12']).errors).toEqual({
      'seat.S12': 'S12 changed while you were picking. Pick again.',
    });
  });

  it('keeps a seat refusal on "Payment received" for the panel, where it shows, and reads the map again', () => {
    const msg = 'S1 was taken by someone else after this hold ran out. Pick another seat and hold it again.';
    expect(routeErrors({ seats: msg }, 'held', ['S1'])).toEqual({ errors: { seats: msg }, refresh: true });
  });

  it('leaves field errors alone and does not read the map again for them', () => {
    expect(routeErrors({ phone: 'Enter a 10-digit mobile number' }, 'form', ['S1'])).toEqual({ errors: { phone: 'Enter a 10-digit mobile number' }, refresh: false });
    expect(routeErrors({ utr: 'A UPI reference is 12 digits.' }, 'held', ['S1'])).toEqual({ errors: { utr: 'A UPI reference is 12 digits.' }, refresh: false });
  });

  it('keeps a seat refusal that names no picked seat for the whole list', () => {
    expect(routeErrors({ seats: 'One booking can have at most 10 seats.' }, 'form', ['S1'])).toEqual({
      errors: { seats: 'One booking can have at most 10 seats.' },
      refresh: true,
    });
  });
});
