'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { formatIstTime } from '@/lib/format';
import { decideRequestAction } from '@/lib/server/request-actions';
import type { RequestCard as Card } from '@/lib/server/requests';
import { toast } from '../Toast';
import ApproveSheet, { type SheetOutcome } from './ApproveSheet';
import RequestCard, { type CardView } from './RequestCard';
import { isGone } from './gone';

/* The seat requests waiting for the person looking, soonest boarding first. One clock ticks for all
   the cards (the conductor's countdown to the team, the team's "Waiting 12 min"); the list is read
   again every 30 seconds while the page is in view, so a new request shows up on the conductor's
   phone (or desk) without a reload. A decided card leaves the list at once, with a toast. A failure
   that leaves the request where it was (the server, the connection) keeps the card and says so on it;
   only a refusal meaning the request is gone (decided, ran out, let go) takes the card away. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const REFRESH_MS = 30_000;

export default function RequestsBoard({
  cards,
  view,
  base,
  showTrip = true,
  title,
  empty,
}: {
  cards: Card[];
  view: CardView;
  /** '/conductor', '/team' or '/admin', for the booking links. */
  base: string;
  showTrip?: boolean;
  /** The desk: a heading over the cards (h2), shown only while there are cards; the cards are then h3. */
  title?: string;
  /** What to show when nothing waits (the page passes its own words; the desk shows nothing). */
  empty?: React.ReactNode;
}) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [now, setNow] = useState<number | null>(null);
  const [gone, setGone] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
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

  function sayOnCard(id: number, message: string | null) {
    setErrors((e) => {
      const next = { ...e };
      if (message) next[id] = message;
      else delete next[id];
      return next;
    });
  }

  async function decline(card: Card, reason: string): Promise<boolean> {
    setBusy(card.id);
    sayOnCard(card.id, null);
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
    if (isGone(message)) {
      toast(message, 'error');
      drop(card.id);
    } else {
      // the request still waits: the card stays, with what went wrong
      sayOnCard(card.id, message);
    }
    return false;
  }

  function sheetDone(outcome: SheetOutcome) {
    const card = approving;
    setApproving(null);
    if (!card) return;
    if (outcome.ok) {
      const until = outcome.holdExpiresAt ? ` The hold lasts until ${formatIstTime(new Date(outcome.holdExpiresAt))}.` : '';
      toast(`${card.seatLabel} approved${outcome.label ? `, with ${outcome.label} for the rest` : ''}. ${card.bookingCode} is ready for payment.${until}`);
    } else toast(outcome.gone, 'error');
    drop(card.id);
  }

  if (shown.length === 0) return empty ? <>{empty}</> : null;

  const list = (
    <>
      <ol className="rq-list" aria-label={title ? undefined : 'Seat requests'}>
        {shown.map((c) => (
          <li key={c.id}>
            <RequestCard
              card={c}
              view={view}
              now={now}
              busy={busy === c.id}
              showTrip={showTrip}
              headingLevel={title ? 3 : 2}
              error={errors[c.id] ?? null}
              bookingHref={`${base}/bookings/${c.bookingId}`}
              onApprove={() => {
                sayOnCard(c.id, null);
                setApproving(c);
              }}
              onDecline={(reason) => decline(c, reason)}
            />
          </li>
        ))}
      </ol>
      <ApproveSheet card={approving} onClose={() => setApproving(null)} onDone={sheetDone} />
    </>
  );

  if (!title) return list;
  return (
    <section className="rq-desk" aria-labelledby="rq-desk-title">
      <h2 className="rq-desk__title" id="rq-desk-title">
        {title}
      </h2>
      {list}
    </section>
  );
}
