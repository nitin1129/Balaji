'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { BookingError } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';
import { PaymentError, confirmPayment, rejectPayment } from '@/lib/server/payments';
import '@/lib/server/payment-hooks';

/* "Payments to check": confirm with the UTR (which issues the ticket) or send back with a reason.
   requireRole first; payments.ts then checks a conductor works the trip. */

export type ConfirmPaymentResult = { ok: true; code: string; ticketToken: string } | { ok: false; errors: Record<string, string> };
export type RejectPaymentResult = { ok: true } | { ok: false; errors: Record<string, string> };

const TROUBLE = 'Not done. Something went wrong on our side. Try again in a minute.';
const id = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function failed(label: string, error: unknown): { ok: false; errors: Record<string, string> } {
  if (error instanceof PaymentError || error instanceof BookingError) return { ok: false, errors: error.fields };
  logError(label, error);
  return { ok: false, errors: { form: TROUBLE } };
}

function refresh() {
  revalidatePath('/admin', 'layout');
  revalidatePath('/team', 'layout');
  revalidatePath('/conductor', 'layout');
}

export async function confirmPaymentAction(proofId: unknown, input: unknown): Promise<ConfirmPaymentResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const f = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  try {
    const r = await confirmPayment(id(proofId), { utr: text(f.utr, 40), duplicateChecked: f.duplicateChecked === true }, me);
    refresh();
    return { ok: true, code: r.code, ticketToken: r.ticketToken };
  } catch (error) {
    return failed('Confirming a payment failed', error);
  }
}

export async function rejectPaymentAction(proofId: unknown, reason: unknown): Promise<RejectPaymentResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  try {
    await rejectPayment(id(proofId), text(reason, 400), me);
    refresh();
    return { ok: true };
  } catch (error) {
    return failed('Sending a payment back failed', error);
  }
}
