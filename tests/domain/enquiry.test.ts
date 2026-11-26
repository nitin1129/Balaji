import { describe, expect, it } from 'vitest';
import { canCancel, cancelledByCustomer, checkPassenger, enquiryTimeline, heldLine, quoteWords, STATUS_CHIP, tidyName } from '@/lib/domain/enquiry';

const at = (min: number) => new Date(Date.UTC(2026, 10, 24, 6, min));
const ev = (kind: string, min: number) => ({ kind, at: at(min) });

describe('the enquiry timeline', () => {
  it('a sent enquiry: Sent done, waiting to be claimed, the rest to come', () => {
    const t = enquiryTimeline('sent', [ev('sent', 0)]);
    expect(t.steps.map((s) => [s.id, s.state])).toEqual([
      ['sent', 'done'],
      ['claimed', 'current'],
      ['seats_held', 'todo'],
      ['payment_check', 'todo'],
      ['ticketed', 'todo'],
    ]);
    expect(t.steps[0].at).toEqual(at(0));
    expect(t.steps[1].at).toBeNull();
    expect(t.end).toBeNull();
  });

  it('follows the status as staff move it on, and a ticket finishes it', () => {
    const held = enquiryTimeline('seats_held', [ev('sent', 0), ev('claimed', 3), ev('seats_held', 9)]);
    expect(held.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(held.steps[2].at).toEqual(at(9));
    const done = enquiryTimeline('ticketed', [ev('sent', 0), ev('ticketed', 40)]);
    expect(done.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(done.steps[4].at).toEqual(at(40));
  });

  it('a cancelled enquiry keeps where it got to, and ends with the cancel', () => {
    const t = enquiryTimeline('cancelled', [ev('sent', 0), ev('claimed', 3), ev('cancelled', 7)]);
    expect(t.steps.map((s) => s.state)).toEqual(['done', 'done', 'skipped', 'skipped', 'skipped']);
    expect(t.end).toEqual({ kind: 'cancelled', at: at(7) });
    const e = enquiryTimeline('expired', [ev('sent', 0)]);
    expect(e.steps.map((s) => s.state)).toEqual(['done', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(e.end).toEqual({ kind: 'expired', at: null });
  });

  it('every status has a chip, and only the stages before a ticket can be cancelled', () => {
    for (const s of ['sent', 'claimed', 'seats_held', 'payment_check', 'ticketed', 'cancelled', 'expired'] as const) {
      expect(STATUS_CHIP[s].label.length).toBeGreaterThan(0);
    }
    expect(['sent', 'claimed', 'seats_held', 'payment_check'].every((s) => canCancel(s as never))).toBe(true);
    expect(['ticketed', 'cancelled', 'expired'].some((s) => canCancel(s as never))).toBe(false);
  });
});

describe('checking a passenger', () => {
  it('needs a name, an age of 1 to 120 and a gender, the same rules in the browser and on the server', () => {
    expect(checkPassenger({ name: 'Meena R', age: '34', gender: 'female' })).toEqual({ ok: true, value: { name: 'Meena R', age: 34, gender: 'female' } });
    expect(checkPassenger({ name: '', age: '', gender: '' })).toEqual({
      ok: false,
      errors: { name: 'Type the passenger’s name', age: 'Type an age from 1 to 120', gender: 'Choose female, male or other' },
    });
    expect(checkPassenger({ name: 'A', age: 0, gender: 'male' })).toMatchObject({ ok: false, errors: { age: expect.any(String) } });
    expect(checkPassenger({ name: 'A', age: '121', gender: 'male' })).toMatchObject({ ok: false, errors: { age: expect.any(String) } });
    expect(checkPassenger({ name: 'A', age: '3.5', gender: 'male' })).toMatchObject({ ok: false, errors: { age: expect.any(String) } });
    expect(checkPassenger({ name: '7', age: '30', gender: 'male' })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
    expect(checkPassenger(null)).toMatchObject({ ok: false });
  });

  it('tidies a name: trims and closes up spaces', () => {
    expect(tidyName('  Meena    R ')).toBe('Meena R');
  });
});

describe('who cancelled, and the quoted total', () => {
  it('reads who cancelled from the cancelled event: the customer, or Bus Radio', () => {
    const events = (by: number | null) => [
      { kind: 'sent', byUser: 7 },
      { kind: 'cancelled', byUser: by },
    ];
    expect(cancelledByCustomer(events(7), 7)).toBe(true);
    expect(cancelledByCustomer(events(2), 7)).toBe(false);
    expect(cancelledByCustomer(events(null), 7)).toBe(false);
    expect(cancelledByCustomer([{ kind: 'sent', byUser: 7 }], 7)).toBe(false);
  });

  it('says when some seats have no fare yet', () => {
    const rupees = (p: number) => `₹${p / 100}`;
    expect(quoteWords([{ farePaise: 50_000 }, { farePaise: 80_000 }], rupees)).toBe('₹1300');
    expect(quoteWords([{ farePaise: 50_000 }, { farePaise: null }], rupees)).toBe('₹500 plus 1 seat with fare on request');
    expect(quoteWords([{ farePaise: null }, { farePaise: null }], rupees)).toBe('₹0 plus 2 seats with fare on request');
  });
});

describe('heldLine', () => {
  const t = (d: Date) => `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  it('says until when the seats are held, and what to do', () => {
    expect(heldLine(at(41), at(20), t)).toBe('Seats held until 6:41. Pay before then to keep them.');
  });
  it('says the hold ran out once the time has passed', () => {
    expect(heldLine(at(20), at(20), t)).toBe('The hold ran out. Our team will hold them again or call you.');
  });
});
