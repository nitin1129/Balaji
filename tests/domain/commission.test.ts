import { describe, expect, it } from 'vitest';
import { bookingCommission, commissionRule, commissionTotals, lineState, type LedgerEntry } from '@/lib/domain/commission';

/* The agent's commission as shown: the totals always add up (earned + reversed − paid out = waiting),
   the stored amount wins over the formula, and each booking's state. */

const sumsUp = (t: ReturnType<typeof commissionTotals>) => t.earnedPaise + t.reversedPaise - t.paidPaise === t.waitingPaise;

describe('commission totals', () => {
  it('are all zero with no entries', () => {
    const t = commissionTotals([], []);
    expect(t).toEqual({ earnedPaise: 0, reversedPaise: 0, paidPaise: 0, waitingPaise: 0, balanced: true });
  });

  it('add up with nothing paid yet', () => {
    const entries: LedgerEntry[] = [
      { kind: 'earned', amountPaise: 6250, payoutId: null },
      { kind: 'earned', amountPaise: 4000, payoutId: null },
      { kind: 'reversed', amountPaise: -4000, payoutId: null },
    ];
    const t = commissionTotals(entries, []);
    expect(t.earnedPaise).toBe(10250);
    expect(t.reversedPaise).toBe(-4000);
    expect(t.paidPaise).toBe(0);
    expect(t.waitingPaise).toBe(6250);
    expect(t.balanced).toBe(true);
    expect(sumsUp(t)).toBe(true);
  });

  it('add up after a payout, and a reversal after it carries into the next one', () => {
    // payout 1 paid two earned entries (6250 + 4000); then the second booking was cancelled
    const entries: LedgerEntry[] = [
      { kind: 'earned', amountPaise: 6250, payoutId: 1 },
      { kind: 'earned', amountPaise: 4000, payoutId: 1 },
      { kind: 'reversed', amountPaise: -4000, payoutId: null },
      { kind: 'earned', amountPaise: 1999, payoutId: null },
    ];
    const t = commissionTotals(entries, [{ amountPaise: 10250 }]);
    expect(t).toMatchObject({ earnedPaise: 12249, reversedPaise: -4000, paidPaise: 10250, waitingPaise: -2001, balanced: true });
    expect(sumsUp(t)).toBe(true);
  });

  it('add up over several payouts, one of them net of a reversal', () => {
    const entries: LedgerEntry[] = [
      { kind: 'earned', amountPaise: 5000, payoutId: 1 },
      { kind: 'earned', amountPaise: 3000, payoutId: 2 },
      { kind: 'reversed', amountPaise: -1000, payoutId: 2 },
      { kind: 'earned', amountPaise: 1000, payoutId: 2 },
      { kind: 'earned', amountPaise: 777, payoutId: null },
    ];
    const t = commissionTotals(entries, [{ amountPaise: 5000 }, { amountPaise: 3000 }]);
    expect(t.waitingPaise).toBe(777);
    expect(t.balanced).toBe(true);
    expect(sumsUp(t)).toBe(true);
  });

  it('say so when the stored payouts and entries disagree, and still show the stored figures', () => {
    const t = commissionTotals([{ kind: 'earned', amountPaise: 5000, payoutId: 1 }], [{ amountPaise: 4900 }]);
    expect(t.paidPaise).toBe(4900);
    expect(t.waitingPaise).toBe(0);
    expect(t.balanced).toBe(false);
  });
});

describe('one booking', () => {
  it('is the total × rate, rounded down to the paisa', () => {
    expect(bookingCommission(124999, 500, 6249)).toEqual({ formulaPaise: 6249, shownPaise: 6249, matches: true });
    expect(bookingCommission(100001, 333, 3330)).toEqual({ formulaPaise: 3330, shownPaise: 3330, matches: true });
  });

  it('shows the stored amount when the formula gives something else', () => {
    expect(bookingCommission(100000, 500, 4800)).toEqual({ formulaPaise: 5000, shownPaise: 4800, matches: false });
  });

  it('is reversed once cancelled, else paid once in a payout, else earned', () => {
    expect(lineState({ reversed: false, earnedPaid: false })).toBe('earned');
    expect(lineState({ reversed: false, earnedPaid: true })).toBe('paid');
    expect(lineState({ reversed: true, earnedPaid: true })).toBe('reversed');
    expect(lineState({ reversed: true, earnedPaid: false })).toBe('reversed');
  });

  it('has the rule in plain words', () => {
    expect(commissionRule('5%')).toBe('You earn 5% of each ticket you refer, once the ticket is confirmed. A cancelled ticket takes it back.');
  });
});
