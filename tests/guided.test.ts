import { describe, expect, it } from 'vitest';
import { ARRIVAL_GRACE_MS, mayCreate } from '@/components/staff/guidedRules';

describe('mayCreate: a guided add page creates only from the ticket, on purpose', () => {
  const at = 10_000;

  it('never from a step before the ticket', () => {
    expect(mayCreate({ isLast: false, who: 'create', arrivedAt: null, now: at })).toBe(false);
    expect(mayCreate({ isLast: false, who: 'other', arrivedAt: null, now: at })).toBe(false);
  });

  it('never from Continue, even if the step has just become the ticket', () => {
    expect(mayCreate({ isLast: true, who: 'continue', arrivedAt: at - 5_000, now: at })).toBe(false);
  });

  it('not from a second click right after arriving (a double-click on Continue)', () => {
    expect(mayCreate({ isLast: true, who: 'create', arrivedAt: at - 120, now: at })).toBe(false);
    expect(mayCreate({ isLast: true, who: 'other', arrivedAt: at - (ARRIVAL_GRACE_MS - 1), now: at })).toBe(false);
  });

  it('from Create, Enter or Ctrl+S once the ticket has been on screen a moment', () => {
    expect(mayCreate({ isLast: true, who: 'create', arrivedAt: at - ARRIVAL_GRACE_MS, now: at })).toBe(true);
    expect(mayCreate({ isLast: true, who: 'other', arrivedAt: at - 2_000, now: at })).toBe(true);
    // reached by the rail or an Edit link, not through Continue: no wait
    expect(mayCreate({ isLast: true, who: 'create', arrivedAt: null, now: at })).toBe(true);
  });
});
