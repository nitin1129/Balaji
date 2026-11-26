import { commissionFor } from '@/lib/domain/upi';

/* How an agent's commission is shown (no database here: the pages and the tests read it). The
   ledger (commission_entries) is the truth: one `earned` entry per confirmed booking, one negative
   `reversed` entry if it is cancelled, each paid once it is in a payout. The formula (total × rate,
   rounded down to the paisa) is shown beside each booking, but where the stored amount differs the
   stored amount is what counts and is what the page shows. */

export type LedgerEntry = { kind: 'earned' | 'reversed'; amountPaise: number; payoutId: number | null };

export type CommissionTotals = {
  /** Every earned entry, before cancellations. */
  earnedPaise: number;
  /** Every reversed entry (negative or 0). */
  reversedPaise: number;
  /** Every payout made to the agent. */
  paidPaise: number;
  /** Every entry not yet in a payout: what the next payout pays. */
  waitingPaise: number;
  /** earned + reversed − paid = waiting. False only if the stored payouts and entries ever disagree. */
  balanced: boolean;
};

/** The four totals from the ledger and the payouts. */
export function commissionTotals(entries: LedgerEntry[], payouts: { amountPaise: number }[]): CommissionTotals {
  let earned = 0;
  let reversed = 0;
  let waiting = 0;
  for (const e of entries) {
    if (e.kind === 'earned') earned += e.amountPaise;
    else reversed += e.amountPaise;
    if (e.payoutId === null) waiting += e.amountPaise;
  }
  const paid = payouts.reduce((s, p) => s + p.amountPaise, 0);
  return { earnedPaise: earned, reversedPaise: reversed, paidPaise: paid, waitingPaise: waiting, balanced: earned + reversed - paid === waiting };
}

/** One booking's commission: the formula beside the stored amount, which wins. */
export function bookingCommission(totalPaise: number, bps: number, storedPaise: number): { formulaPaise: number; shownPaise: number; matches: boolean } {
  const formulaPaise = commissionFor(totalPaise, bps);
  return { formulaPaise, shownPaise: storedPaise, matches: formulaPaise === storedPaise };
}

export type LineState = 'earned' | 'paid' | 'reversed';

/** A booking's state: reversed once cancelled (whether or not it had been paid), else paid once in a payout, else earned. */
export function lineState(line: { reversed: boolean; earnedPaid: boolean }): LineState {
  if (line.reversed) return 'reversed';
  return line.earnedPaid ? 'paid' : 'earned';
}

/** The line that says how commission works, at this agent's rate ("5%"). */
export function commissionRule(rateWords: string): string {
  return `You earn ${rateWords} of each ticket you refer, once the ticket is confirmed. A cancelled ticket takes it back.`;
}
