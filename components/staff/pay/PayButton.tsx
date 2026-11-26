'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, CopyIcon, ImageIcon, WalletIcon } from '@/components/icons';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstTime } from '@/lib/format';
import { addProofAction, createPayAction, currentPayAction, type PayCardData } from '@/lib/server/pay-actions';
import Button from '../Button';
import { toast } from '../Toast';
import '@/styles/staff/payments.css';

/* "Ask for payment" on a held booking: the server picks the next UPI ID in rotation and makes a pay
   request for the booking's total, with the code as the note. The card shows the amount, the QR to
   show the customer, the UPI ID and the pay link with Copy and Share (WhatsApp), and the time left.
   Pressing it again makes a fresh request on the next ID and the old link stops working. A booking
   from an enquiry also gets the card in the customer's chat. A screenshot that came another way
   (WhatsApp) can be added here: it joins Payments to check. */

const OFFLINE = 'Not done. Check the connection and try again.';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      window.setTimeout(() => setDone(false), 1600);
    } catch {
      toast('Could not copy. Select it and copy by hand.', 'error');
    }
  }
  return (
    <button type="button" className="st-iconbtn" onClick={copy} aria-label={done ? `${label} copied` : `Copy ${label}`}>
      {done ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}

function useLeft(expiresAt: string | null): { text: string; low: boolean; over: boolean } {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!expiresAt || now === null) return { text: '', low: false, over: false };
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return { text: 'Link ran out', low: true, over: true };
  const s = Math.ceil(ms / 1000);
  return { text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`, low: ms < 5 * 60_000, over: false };
}

export default function PayButton({ bookingId, code, onAsked }: { bookingId: number; code: string; onAsked?: () => void }) {
  const [pay, setPay] = useState<PayCardData | null>(null);
  const [error, setError] = useState<{ text: string; noUpi?: boolean } | null>(null);
  const [busy, setBusy] = useState<'pay' | 'shot' | null>(null);
  const [loaded, setLoaded] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const left = useLeft(pay?.expiresAt ?? null);

  useEffect(() => {
    let alive = true;
    currentPayAction(bookingId)
      .then((r) => {
        if (alive && r.ok) setPay(r.pay);
      })
      .catch(() => {})
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [bookingId]);

  async function ask() {
    setBusy('pay');
    setError(null);
    try {
      const r = await createPayAction(bookingId);
      if (!r.ok) setError({ text: r.errors.upi ?? r.errors.form ?? Object.values(r.errors)[0] ?? OFFLINE, noUpi: Boolean(r.errors.upi) });
      else {
        setPay(r.pay);
        toast(pay ? `New pay link for ${code}. The old one no longer works.` : `Pay link ready for ${code}`);
        onAsked?.();
      }
    } catch {
      setError({ text: OFFLINE });
    }
    setBusy(null);
  }

  async function addShot(file: File | undefined) {
    if (!file) return;
    setBusy('shot');
    setError(null);
    const form = new FormData();
    form.set('bookingId', String(bookingId));
    form.set('file', file);
    try {
      const r = await addProofAction(form);
      if (!r.ok) setError({ text: r.errors.file ?? r.errors.form ?? OFFLINE });
      else toast('Screenshot added to Payments to check');
    } catch {
      setError({ text: OFFLINE });
    }
    if (fileRef.current) fileRef.current.value = '';
    setBusy(null);
  }

  async function share() {
    if (!pay) return;
    const text = `Pay ${formatPaise(pay.amountPaise)} for Bus Radio booking ${code}: ${pay.url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Pay for ${code}`, text });
        return;
      } catch {
        // closed or not allowed: fall back to WhatsApp below
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }

  const live = pay && !left.over;

  return (
    <div className="py-pay">
      {live ? (
        <div className="py-card" aria-label={`Pay request for ${code}`}>
          <div className="py-card__top">
            <p className="py-card__amount">{formatPaise(pay.amountPaise)}</p>
            <p className="py-card__time" data-low={left.low || undefined}>
              {left.text || `Until ${formatIstTime(new Date(pay.expiresAt))}`}
            </p>
          </div>
          <div className="py-card__body">
            {pay.qr ? <span className="py-qr" dangerouslySetInnerHTML={{ __html: pay.qr }} /> : null}
            <dl className="py-card__facts">
              <div>
                <dt>Pay to</dt>
                <dd className="py-copyrow">
                  <span className="py-mono">{pay.vpa}</span>
                  <CopyButton text={pay.vpa} label="UPI ID" />
                </dd>
              </div>
              <div>
                <dt>Name in the UPI app</dt>
                <dd>{pay.payee}</dd>
              </div>
              <div>
                <dt>Pay link</dt>
                <dd className="py-copyrow">
                  <span className="py-mono">{pay.url.replace(/^https?:\/\//, '')}</span>
                  <CopyButton text={pay.url} label="pay link" />
                </dd>
              </div>
            </dl>
          </div>
          <div className="py-card__acts">
            <Button size="sm" variant="secondary" onClick={share}>
              Send the link
            </Button>
            <Button size="sm" variant="ghost" onClick={ask} loading={busy === 'pay'} disabled={busy !== null}>
              New pay link
            </Button>
          </div>
        </div>
      ) : (
        <Button icon={WalletIcon} onClick={ask} loading={busy === 'pay'} disabled={busy !== null || !loaded}>
          Ask for payment by UPI
        </Button>
      )}

      {error ? (
        <p className="st-field__error" role="alert">
          <AlertIcon />
          {error.text}
          {error.noUpi ? (
            <>
              {' '}
              <a className="st-link" href="/admin/upi">
                UPI IDs
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      <label className="py-file">
        <span className={`st-btn st-btn--ghost st-btn--sm`} aria-busy={busy === 'shot' || undefined}>
          {busy === 'shot' ? <span className="st-btn__spinner" aria-hidden="true" /> : <ImageIcon />}
          <span className="st-btn__label">Add a payment screenshot</span>
        </span>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy !== null} onChange={(e) => addShot(e.target.files?.[0])} />
      </label>
    </div>
  );
}
