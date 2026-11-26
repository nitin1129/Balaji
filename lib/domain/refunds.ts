import type { RefundTier } from './settings';

/* Refunds on cancelling a whole booking, redBus style: the percent comes from the admin's tiers, by
   whole hours before the passenger's own boarding time (not the first stop's). Pure rules only. */

export { type RefundTier, DEFAULT_REFUND_TIERS as DEFAULT_TIERS, checkRefundTiers as checkTiers } from './settings';

const HOUR = 3_600_000;

/**
 * What cancelling at `at` gives back: the first tier whose hours the time before boarding reaches
 * (48 h exactly is still the 48 h tier), 0 % once boarding time has come. The refund is rounded
 * down to the whole rupee. `hoursBefore` is whole hours, negative after boarding.
 */
export function refundFor(totalPaise: number, boardAt: Date, at: Date, tiers: RefundTier[]): { percent: number; refundPaise: number; hoursBefore: number } {
  const ms = boardAt.getTime() - at.getTime();
  const hoursBefore = Math.floor(ms / HOUR);
  let percent = 0;
  if (ms > 0) {
    const sorted = [...tiers].sort((a, b) => b.minHours - a.minHours);
    percent = sorted.find((t) => ms >= t.minHours * HOUR)?.percent ?? 0;
  }
  const total = Math.max(0, Math.floor(totalPaise));
  const refundPaise = Math.floor((total * percent) / 100 / 100) * 100;
  return { percent, refundPaise, hoursBefore };
}

/** "more than 48 hours before boarding" / "less than 24 hours before boarding" / "after boarding". */
export function tierWords(hoursBefore: number, percent: number, tiers: RefundTier[]): string {
  if (hoursBefore < 0) return 'after boarding time';
  const sorted = [...tiers].sort((a, b) => b.minHours - a.minHours);
  const i = sorted.findIndex((t) => t.percent === percent && hoursBefore >= t.minHours);
  if (i < 0) return 'before boarding';
  const tier = sorted[i];
  if (tier.minHours === 0) return i > 0 ? `less than ${sorted[i - 1].minHours} hours before boarding` : 'before boarding';
  return `${tier.minHours} hours or more before boarding`;
}

/** One sentence per tier, for the settings card and the cancel sheet: "48 h or more: 90 % back". */
export function tierLines(tiers: RefundTier[]): string[] {
  const sorted = [...tiers].sort((a, b) => b.minHours - a.minHours);
  const lines = sorted.map((t, i) =>
    t.minHours === 0
      ? `Under ${i > 0 ? sorted[i - 1].minHours : 0} h: ${t.percent} % back`
      : i === 0
        ? `${t.minHours} h or more: ${t.percent} % back`
        : `${t.minHours} to ${sorted[i - 1].minHours} h: ${t.percent} % back`,
  );
  lines.push('After boarding: nothing back');
  return lines;
}

/** Reasons offered as chips on the customer's sheet (the reason is optional). */
export const CANCEL_REASONS = ['Plans changed', 'Booked by mistake', 'Found another bus', 'Trip delayed or changed', 'Health or family reason'] as const;
