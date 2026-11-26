'use client';

import { useEffect, useState } from 'react';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstTime } from '@/lib/format';
import { chatPayAction, type ChatPayCard as Card } from '@/lib/server/pay-actions';
import '@/styles/pay-card.css';

/* A `pay` message in a chat thread: the amount, "Open UPI app" (the upi://pay link, amount and
   booking code filled in), the QR for paying from another phone, the UPI ID with Copy and the time
   left. Read fresh from the server by its request id, so a replaced or paid request says so. */

const STATE_WORDS = {
  paid: 'Paid. Thank you.',
  expired: 'This pay request ran out. Ask for a new one.',
  replaced: 'A newer pay request replaced this one.',
} as const;

export default function ChatPayCard({ payRequestId, customer }: { payRequestId: number; customer: boolean }) {
  const [card, setCard] = useState<Card | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    chatPayAction(payRequestId)
      .then((c) => alive && setCard(c))
      .catch(() => alive && setCard(null));
    return () => {
      alive = false;
    };
  }, [payRequestId]);

  if (card === undefined) return <div className="pc" aria-busy="true"><p className="pc__note">Loading the payment request…</p></div>;
  if (card === null) return <div className="pc"><p className="pc__note">A UPI payment request was sent.</p></div>;

  async function copy() {
    try {
      await navigator.clipboard.writeText(card!.vpa);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // the UPI ID stays on screen to copy by hand
    }
  }

  const open = card.state === 'open';
  return (
    <div className="pc" data-state={card.state}>
      <div className="pc__top">
        <p className="pc__label">Pay for {card.bookingCode}</p>
        {open ? <p className="pc__label">until {formatIstTime(new Date(card.expiresAt))}</p> : null}
      </div>
      <p className="pc__amount">{formatPaise(card.amountPaise)}</p>
      {open ? (
        <>
          {customer ? (
            <a className="pc__btn" href={card.uri}>
              Open UPI app to pay
            </a>
          ) : (
            <a className="pc__btn" href={card.url} target="_blank" rel="noopener">
              Open pay page
            </a>
          )}
          {card.qr ? <span className="pc__qr" dangerouslySetInnerHTML={{ __html: card.qr }} /> : null}
          <p className="pc__row">
            <span className="pc__vpa">{card.vpa}</span>
            <button type="button" className="pc__copy" onClick={copy} aria-label={copied ? 'UPI ID copied' : 'Copy UPI ID'}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </p>
          <p className="pc__note">{customer ? 'After paying, send the screenshot here.' : `Paying ${card.payee}.`}</p>
        </>
      ) : (
        <p className="pc__note">{STATE_WORDS[card.state as keyof typeof STATE_WORDS]}</p>
      )}
    </div>
  );
}
