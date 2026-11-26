'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { claimQueueAction } from '@/lib/server/enquiry-queue-actions';
import Button from '../Button';
import { toast } from '../Toast';

/* "Pick up" (or an agent's "Claim"): the enquiry becomes this person's, if the routing allows it
   now (agents before team_at, the team after). Someone faster gets told who has it, as a toast;
   the list reads again either way so it shows who has it now. */

export default function ClaimButton({ id, label, primary = false, verb = 'Pick up' }: { id: number; label: string; primary?: boolean; verb?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [, startRefresh] = useTransition();

  async function claim() {
    setBusy(true);
    let r: Awaited<ReturnType<typeof claimQueueAction>>;
    try {
      r = await claimQueueAction(id);
    } catch {
      r = { ok: false, error: 'Not saved. Check the connection and try again.' };
    }
    setBusy(false);
    if (r.ok) toast(`${verb === 'Claim' ? 'Claimed' : 'Picked up'}. It is yours now.`);
    else toast(r.error, 'error');
    startRefresh(() => router.refresh());
  }

  return (
    <Button size={primary ? 'md' : 'sm'} variant={primary ? 'primary' : 'secondary'} loading={busy} onClick={claim}>
      {verb}<span className="sr-only">, {label}</span>
    </Button>
  );
}
