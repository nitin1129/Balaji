'use server';

import { revalidatePath } from 'next/cache';
import { cancelMyEnquiry, createEnquiry, EnquiryError, type EnquiryErrors, type EnquiryInput } from '@/lib/server/enquiries';
import { currentUser } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';

/* The trip page's "Send enquiry" and My trips' "Cancel enquiry" call these from the browser. Each
   checks first that a customer is signed in (a signed-out press answers `signIn`, so the page can
   send them to log in and back with the seats kept), lets lib/server/enquiries check everything
   again in a transaction, and answers with readable errors instead of throwing, so the form keeps
   what was typed. */

export type EnquiryActionResult =
  | { ok: true; id: number }
  | { ok: false; errors: EnquiryErrors; signIn?: true; existingId?: number; myTrips?: true };

const SERVER_TROUBLE = 'Not sent. Something went wrong on our side. Try again in a minute.';
const LOG_IN = 'Log in to send your enquiry. Your seats stay picked.';
const STAFF = 'Enquiries are sent from a customer account. You are signed in with a staff or agent account.';

async function customer(): Promise<{ id: number } | { refused: EnquiryActionResult }> {
  const me = await currentUser();
  if (!me) return { refused: { ok: false, signIn: true, errors: { form: LOG_IN } } };
  if (me.role !== 'customer') return { refused: { ok: false, errors: { form: STAFF } } };
  return { id: me.id };
}

export async function sendEnquiryAction(input: unknown): Promise<EnquiryActionResult> {
  const me = await customer();
  if ('refused' in me) return me.refused;
  try {
    const { id } = await createEnquiry(input as EnquiryInput, me.id);
    revalidatePath('/account');
    return { ok: true, id };
  } catch (error) {
    if (error instanceof EnquiryError) {
      return { ok: false, errors: error.fields, existingId: error.existingId, ...(error.myTrips ? { myTrips: true as const } : {}) };
    }
    logError('Enquiry not sent', error);
    return { ok: false, errors: { form: SERVER_TROUBLE } };
  }
}

export async function cancelEnquiryAction(id: unknown): Promise<EnquiryActionResult> {
  const me = await customer();
  if ('refused' in me) return me.refused;
  const n = typeof id === 'number' ? id : Number.NaN;
  try {
    await cancelMyEnquiry(n, me.id);
    revalidatePath('/account');
    revalidatePath(`/account/enquiries/${n}`);
    return { ok: true, id: n };
  } catch (error) {
    if (error instanceof EnquiryError) return { ok: false, errors: error.fields };
    logError('Enquiry not cancelled', error);
    return { ok: false, errors: { form: 'Not cancelled. Something went wrong on our side. Try again in a minute.' } };
  }
}
