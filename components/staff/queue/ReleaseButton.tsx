'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { releaseQueueAction } from '@/lib/server/enquiry-queue-actions';
import Button from '../Button';
import { toast } from '../Toast';

/* Let a claim go (the team's own, an agent's own) or, for admin, take an agent's claim back. It asks
   once, in place, and says where the enquiry goes: back to the team queue, unclaimed. */

export default function ReleaseButton({ id, takeBack = false, after }: { id: number; takeBack?: boolean; after?: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, startRefresh] = useTransition();
  const boxRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (asking) boxRef.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus();
  }, [asking]);

  async function release() {
    setBusy(true);
    let r: Awaited<ReturnType<typeof releaseQueueAction>>;
    try {
      r = await releaseQueueAction(id);
    } catch {
      r = { ok: false, error: 'Not saved. Check the connection and try again.' };
    }
    setBusy(false);
    setAsking(false);
    if (!r.ok) {
      toast(r.error, 'error');
      return;
    }
    toast(takeBack ? 'Taken back. It is in the team queue now.' : 'Let go. It is in the team queue now.');
    startRefresh(() => (after ? router.push(after) : router.refresh()));
  }

  const word = takeBack ? 'Take back' : 'Let it go';
  if (!asking) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
        {word}
      </Button>
    );
  }
  return (
    <span ref={boxRef} className="ag-confirm" role="group" aria-label={word}>
      <span className="ag-confirm__text">{takeBack ? 'Move it to the team queue?' : 'Back to the team queue?'}</span>
      <Button size="sm" variant="danger" loading={busy} onClick={release}>
        {word}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
        Keep it
      </Button>
    </span>
  );
}
