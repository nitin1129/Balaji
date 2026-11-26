'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { PayError, checkPayViewer, createPayRequest, currentPayRequest, payViewForChat } from '@/lib/server/pay';
import { PaymentError, proofFromPayPage, proofFromStaff } from '@/lib/server/payments';
import '@/lib/server/payment-hooks';

/* The Pay button and the pay page call these. Staff actions start with requireRole and then the
   trip check (a conductor only on his own trips); the pay page's upload needs no sign-in: the pay
   code is the key, and only a booking not paid yet takes a screenshot. */

export type PayCardData = { code: string; url: string; uri: string; qr: string; amountPaise: number; vpa: string; payee: string; expiresAt: string };
export type PayActionResult = { ok: true; pay: PayCardData | null } | { ok: false; errors: Record<string, string> };
export type PlainResult = { ok: true } | { ok: false; errors: Record<string, string> };

const TROUBLE = 'Not done. Something went wrong on our side. Try again in a minute.';
const id = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

function failed(label: string, error: unknown): { ok: false; errors: Record<string, string> } {
  if (error instanceof PayError || error instanceof PaymentError) return { ok: false, errors: error.fields };
  logError(label, error);
  return { ok: false, errors: { form: TROUBLE } };
}

function refresh() {
  revalidatePath('/admin', 'layout');
  revalidatePath('/team', 'layout');
  revalidatePath('/conductor', 'layout');
}

/** The booking's open pay request, if there is one (the Pay panel on load). */
export async function currentPayAction(bookingId: unknown): Promise<PayActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  try {
    await checkPayViewer(id(bookingId), me);
    const cur = await currentPayRequest(id(bookingId));
    return { ok: true, pay: cur ? { ...cur, expiresAt: cur.expiresAt.toISOString() } : null };
  } catch (error) {
    return failed('Reading a pay request failed', error);
  }
}

/** Pay: a new request on the next UPI ID (the older one replaced), posted to the chat when there is one. */
export async function createPayAction(bookingId: unknown): Promise<PayActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  try {
    const r = await createPayRequest(id(bookingId), me);
    const cur = await currentPayRequest(id(bookingId));
    refresh();
    return { ok: true, pay: cur ? { ...cur, expiresAt: cur.expiresAt.toISOString() } : { ...r, qr: '', expiresAt: r.expiresAt.toISOString() } };
  } catch (error) {
    return failed('Making a pay request failed', error);
  }
}

/** Staff add a screenshot the customer sent another way: it joins Payments to check. */
export async function addProofAction(form: FormData): Promise<PlainResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const file = form.get('file');
  if (!(file instanceof File)) return { ok: false, errors: { file: 'Pick the screenshot of the payment.' } };
  try {
    await proofFromStaff(id(Number(form.get('bookingId'))), file, me);
    refresh();
    return { ok: true };
  } catch (error) {
    return failed('Adding a payment screenshot failed', error);
  }
}

/** The customer sends the screenshot from the pay page. No sign-in: the code in the link is the key. */
export async function sendScreenshotAction(form: FormData): Promise<PlainResult> {
  const code = form.get('code');
  const file = form.get('file');
  if (typeof code !== 'string') return { ok: false, errors: { form: 'That pay link is not right.' } };
  if (!(file instanceof File)) return { ok: false, errors: { file: 'Pick the screenshot of the payment.' } };
  try {
    await proofFromPayPage(code, file);
    refresh();
    return { ok: true };
  } catch (error) {
    return failed('Sending a payment screenshot failed', error);
  }
}

export type ChatPayCard = { code: string; bookingCode: string; amountPaise: number; vpa: string; payee: string; uri: string; qr: string; url: string; expiresAt: string; state: 'open' | 'paid' | 'expired' | 'replaced' };

/** A pay card in the chat: for the people who may see it (pay.ts payViewForChat), else null. */
export async function chatPayAction(payRequestId: unknown): Promise<ChatPayCard | null> {
  const me = await requireRole('admin', 'team', 'conductor', 'agent', 'customer');
  try {
    const v = await payViewForChat(id(payRequestId), me);
    return v ? { ...v, expiresAt: v.expiresAt.toISOString() } : null;
  } catch (error) {
    logError('Reading a chat pay card failed', error);
    return null;
  }
}
