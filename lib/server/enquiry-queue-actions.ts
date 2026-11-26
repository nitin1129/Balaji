'use server';

import { revalidatePath } from 'next/cache';
import { claimEnquiry, QueueError, releaseEnquiry } from '@/lib/server/enquiry-queue';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';

/* Claiming and letting go of enquiries, for agents, the ticket team and the admin. The routing rules
   (agents first, then the team) are checked in claimEnquiry; readable errors come back, never thrown. */

export type QueueActionResult = { ok: true } | { ok: false; error: string };

const idOf = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

function refresh() {
  revalidatePath('/admin', 'layout');
  revalidatePath('/team', 'layout');
  revalidatePath('/agent', 'layout');
  revalidatePath('/conductor', 'layout');
  revalidatePath('/account', 'layout');
}

async function run(label: string, work: () => Promise<void>): Promise<QueueActionResult> {
  try {
    await work();
  } catch (error) {
    if (error instanceof QueueError) return { ok: false, error: error.message };
    logError(label, error);
    return { ok: false, error: 'Not saved. Something went wrong on our side. Try again in a minute.' };
  }
  refresh();
  return { ok: true };
}

/** "Claim": the enquiry becomes this person's, if the routing allows it now. */
export async function claimQueueAction(enquiryId: unknown): Promise<QueueActionResult> {
  const me = await requireRole('admin', 'team', 'agent');
  return run('Claiming an enquiry failed', () => claimEnquiry(idOf(enquiryId), me));
}

/** Let a claim go (or, for admin, take an agent's claim back into the team queue). */
export async function releaseQueueAction(enquiryId: unknown): Promise<QueueActionResult> {
  const me = await requireRole('admin', 'team', 'agent');
  return run('Letting an enquiry go failed', () => releaseEnquiry(idOf(enquiryId), me));
}
