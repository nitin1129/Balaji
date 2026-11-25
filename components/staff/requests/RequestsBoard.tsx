'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { decideRequestAction } from '@/lib/server/request-actions';
import type { RequestCard as Card } from '@/lib/server/requests';
import { toast } from '../Toast';
import ApproveSheet, { type SheetOutcome } from './ApproveSheet';
import RequestCard, { type CardView } from './RequestCard';

/* The seat requests waiting for the person looking, soonest boarding first. One clock ticks for all
   the cards (the conductor's countdown to the team, the team's "Waiting 12 min"); the list is read
   again every 30 seconds while the page is in view, so a new request shows up on the conductor's
   phone without a reload. A decided card leaves the list at once, with a toast saying what happened. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const REFRESH_MS = 30_000;

export default function RequestsBoard({
  cards,
  view,
  base,
  showTrip = true,
  empty,
}: {
  cards: Card[];
  view: CardView;
  /** '/conductor', '/team' or '/admin', for the booking links. */
  base: string;
  showTrip?: boolean;
  /** What to show when nothing waits (the page passes its own words; the desk shows nothing). */
  empty?: React.ReactNode;
}) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [now, setNow] = useState<number | null>(null);
  const [gone, setGone] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const [approving, setApproving] = useState<Card | null>(null);

  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router]);

  // the clock, once mounted (the server's time would not match the phone's for a second)
  useEffect(() => {
    setNow(Date.now());
    if (cards.length === 0) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [cards.length]);

  // new requests arrive while the page is open
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const t = window.setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  // a card the server no longer sends can be forgotten
  useEffect(() => {
    setGone((g) => {
      const ids = new Set(cards.map((c) => c.id));
      const next = new Set([...g].filter((id) => ids.has(id)));
      return next.size === g.size ? g : next;
    });
  }, [cards]);

  const shown = cards.filter((c) => !gone.has(c.id));

  function drop(id: number) {
    setGone((g) => new Set(g).add(id));
    refresh();
  }

  async function decline(card: Card, reason: string): Promise<boolean> {
    setBusy(card.id);
    let r: Awaited<ReturnType<typeof decideRequestAction>>;
    try {
      r = await decideRequestAction(card.id, { approve: false, reason: reason.trim() || undefined });
    } catch {
      r = { ok: false, errors: { form: OFFLINE } };
    }
    setBusy(null);
    if (r.ok) {
      toast(`${card.seatLabel} declined. ${card.bookingCode} stays on hold so the team can pick another seat.`, 'info');
      drop(card.id);
      return true;
    }
    const message = r.errors.form ?? Object.values(r.errors)[0] ?? 'Not saved.';
    toast(message, 'error');
    if (message !== OFFLINE) drop(card.id);
    return false;
  }

  function sheetDone(outcome: SheetOutcome) {
    const card = approving;
    setApproving(null);
    if (!card) return;
    if (outcome.ok) toast(`${card.seatLabel} approved, with ${outcome.label} for the rest. ${card.bookingCode} is ready for payment.`);
    else toast(outcome.gone, 'error');
    drop(card.id);
  }

  if (shown.length === 0) return empty ? <>{empty}</> : null;

  return (
    <>
      <ol className="rq-list" aria-label="Seat requests">
        {shown.map((c) => (
          <li key={c.id}>
            <RequestCard
              card={c}
              view={view}
              now={now}
              busy={busy === c.id}
              showTrip={showTrip}
              bookingHref={`${base}/bookings/${c.bookingId}`}
              onApprove={() => setApproving(c)}
              onDecline={(reason) => decline(c, reason)}
            />
          </li>
        ))}
      </ol>
      <ApproveSheet card={approving} onClose={() => setApproving(null)} onDone={sheetDone} />
    </>
  );
}
