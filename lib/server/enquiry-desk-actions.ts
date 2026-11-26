'use server';

import { revalidatePath } from 'next/cache';
import { claimEnquiry, EnquiryDeskError } from '@/lib/server/enquiry-desk';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';

/* The Enquiries queue and an enquiry's panel call these. Admin and the ticket team only (agents come
   in step 6); readable errors come back, never thrown. */

export type ClaimResult = { ok: true } | { ok: false; error: string };

/** "Pick up": the enquiry becomes this person's. */
export async function claimEnquiryAction(enquiryId: unknown): Promise<ClaimResult> {
  const me = await requireRole('admin', 'team');
  const id = typeof enquiryId === 'number' && Number.isSafeInteger(enquiryId) && enquiryId > 0 ? enquiryId : 0;
  try {
    await claimEnquiry(id, me);
    revalidatePath('/admin', 'layout');
    revalidatePath('/team', 'layout');
    revalidatePath('/account', 'layout');
    return { ok: true };
  } catch (error) {
    if (error instanceof EnquiryDeskError) return { ok: false, error: error.message };
    logError('Claiming an enquiry failed', error);
    return { ok: false, error: 'Not saved. Something went wrong on our side. Try again in a minute.' };
  }
}
