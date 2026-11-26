'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { claimEnquiryAction } from '@/lib/server/enquiry-desk-actions';
import Button from '../Button';
import { toast } from '../Toast';

/* "Pick up": the enquiry becomes this person's. Someone faster gets told who has it, as a toast;
   the list reads again either way so it shows who has it now. */

export default function ClaimButton({ id, label, primary = false }: { id: number; label: string; primary?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [, startRefresh] = useTransition();

  async function claim() {
    setBusy(true);
    let r: Awaited<ReturnType<typeof claimEnquiryAction>>;
    try {
      r = await claimEnquiryAction(id);
    } catch {
      r = { ok: false, error: 'Not saved. Check the connection and try again.' };
    }
    setBusy(false);
    if (r.ok) toast('Picked up. It is yours now.');
    else toast(r.error, 'error');
    startRefresh(() => router.refresh());
  }

  return (
    <Button size={primary ? 'md' : 'sm'} variant={primary ? 'primary' : 'secondary'} loading={busy} onClick={claim}>
      Pick up<span className="sr-only">, {label}</span>
    </Button>
  );
}
