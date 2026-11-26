'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { BookingError } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';
import { approveCancellation, cancellationPreview, declineCancellation, recordRefund, requestCancellation } from '@/lib/server/cancellations';

/* The cancel sheets and the Cancellations queue call these. Each checks the person's role first
   (cancellations.ts then checks this booking is theirs to ask about or decide), rebuilds the input
   field by field, and answers with readable errors instead of throwing. */

export type CancelErrors = Record<string, string>;
export type CancelResult = { ok: true } | { ok: false; errors: CancelErrors };
export type PreviewResult =
  | { ok: true; percent: number; refundPaise: number; hoursBefore: number; totalPaise: number; allowed: boolean; why: string | null }
  | { ok: false; errors: CancelErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

const fields = (input: unknown): Record<string, unknown> => (input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {});
const id = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0);
const str = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);

function refresh() {
  revalidatePath('/admin', 'layout');
  revalidatePath('/team', 'layout');
  revalidatePath('/conductor', 'layout');
  revalidatePath('/account');
  revalidatePath('/t/[token]', 'page');
}

async function run(label: string, fn: () => Promise<unknown>): Promise<CancelResult> {
  try {
    await fn();
    refresh();
    return { ok: true };
  } catch (error) {
    if (error instanceof BookingError) return { ok: false, errors: error.fields };
    logError(label, error);
    return { ok: false, errors: { form: SERVER_TROUBLE } };
  }
}

/** "Cancel this ticket": a customer for their own, an agent for one he referred, staff for anyone. */
export async function requestCancellationAction(bookingId: unknown, reason: unknown): Promise<CancelResult> {
  const me = await requireRole('customer', 'agent', 'admin', 'team', 'conductor');
  return run('Asking to cancel a booking failed', () => requestCancellation(id(bookingId), str(reason, 300) ?? null, me));
}

/** What cancelling now would give back, read when the sheet opens. */
export async function cancelPreviewAction(bookingId: unknown): Promise<PreviewResult> {
  const me = await requireRole('customer', 'agent', 'admin', 'team', 'conductor');
  try {
    const p = await cancellationPreview(id(bookingId), me);
    return { ok: true, percent: p.percent, refundPaise: p.refundPaise, hoursBefore: p.hoursBefore, totalPaise: p.totalPaise, allowed: p.allowed, why: p.why };
  } catch (error) {
    if (error instanceof BookingError) return { ok: false, errors: error.fields };
    logError('Reading a cancellation preview failed', error);
    return { ok: false, errors: { form: 'Could not work out the refund. Try again in a minute.' } };
  }
}

/** Approve, optionally with another refund amount in whole rupees (then a note is needed). */
export async function approveCancellationAction(cancellationId: unknown, input: unknown): Promise<CancelResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const f = fields(input);
  let refundPaise: number | undefined;
  if (typeof f.refundRupees === 'string' && f.refundRupees.trim() !== '') {
    const raw = f.refundRupees.replace(/[₹,\s]/g, '');
    if (!/^\d{1,7}$/.test(raw)) return { ok: false, errors: { amount: 'Type the refund in whole rupees, like 1125.' } };
    refundPaise = Number(raw) * 100;
  }
  return run('Approving a cancellation failed', () => approveCancellation(id(cancellationId), { refundPaise, note: str(f.note, 300) }, me));
}

export async function declineCancellationAction(cancellationId: unknown, reason: unknown): Promise<CancelResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  return run('Declining a cancellation failed', () => declineCancellation(id(cancellationId), str(reason, 300) ?? '', me));
}

/** "Refund paid", with the UPI reference when there is one. */
export async function recordRefundAction(cancellationId: unknown, input: unknown): Promise<CancelResult> {
  const me = await requireRole('admin', 'team');
  const f = fields(input);
  return run('Recording a refund failed', () => recordRefund(id(cancellationId), { utr: str(f.utr, 40), note: str(f.note, 300) }, me));
}
