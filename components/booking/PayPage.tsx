'use client';

import { useEffect, useRef, useState } from 'react';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstTime } from '@/lib/format';
import { sendScreenshotAction } from '@/lib/server/pay-actions';
import { CheckIcon, InfoIcon } from './icons';

/* The pay page behind the short link: on a phone it tries the UPI app once on load (in-app browsers
   like WhatsApp's drop a bare redirect to upi://, so this is a page, not a 302), and always shows the
   big Pay button, the QR for paying from another phone, the UPI ID with Copy, the booking code and
   the time left. After paying, the customer sends the screenshot here. */

type View = {
  code: string;
  bookingCode: string;
  amountPaise: number;
  vpa: string;
  payee: string;
  uri: string;
  qr: string;
  expiresAt: string;
  state: 'open' | 'paid' | 'expired' | 'replaced';
};

/** The slip's top: the bus's red livery with the painted name, like the ticket. */
function Band({ kind }: { kind: string }) {
  return (
    <header className="bk-pay__band">
      <span className="bk-pay__wm" aria-hidden="true">
        Bus Radio
      </span>
      <span className="bk-pay__kind">{kind}</span>
      <svg className="bk-pay__swoosh" viewBox="0 0 400 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M0 24V14C90 2 190 0 280 8s90 10 120 6v10Z" />
      </svg>
    </header>
  );
}

const isPhone = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

function useLeft(end: string) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (now === null) return null;
  const ms = new Date(end).getTime() - now;
  if (ms <= 0) return { over: true, text: 'Time is up' };
  const s = Math.ceil(ms / 1000);
  return { over: false, text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, low: ms < 5 * 60_000 };
}

export default function PayPage({ view, business }: { view: View; business: string }) {
  const left = useLeft(view.expiresAt);
  const open = view.state === 'open' && !left?.over;
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // on a phone, open the UPI app once (not again on a reload)
  useEffect(() => {
    if (view.state !== 'open' || !isPhone()) return;
    const key = `bk-pay-tried-${view.code}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      // private mode: try once per load
    }
    window.location.href = view.uri;
  }, [view.code, view.state, view.uri]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(view.vpa);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr('Could not copy. Press and hold the UPI ID to copy it.');
    }
  }

  async function send(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErr(null);
    const form = new FormData();
    form.set('code', view.code);
    form.set('file', file);
    try {
      const r = await sendScreenshotAction(form);
      if (r.ok) setSent(true);
      else setErr(r.errors.file ?? r.errors.form ?? 'Not sent. Try again.');
    } catch {
      setErr('Not sent. Check the connection and try again.');
    }
    if (fileRef.current) fileRef.current.value = '';
    setBusy(false);
  }

  if (view.state !== 'open' && view.state !== 'expired') {
    return (
      <section className="bk-pay bk-pay--done" aria-labelledby="bk-pay-title">
        <Band kind={view.state === 'paid' ? 'Paid' : 'UPI payment'} />
        <div className="bk-pay__body">
          {view.state === 'paid' ? (
            <span className="bk-pay__tick" aria-hidden="true">
              <CheckIcon />
            </span>
          ) : null}
          <h1 className="bk-pay__title" id="bk-pay-title">
            {view.state === 'paid' ? 'Paid. Thank you.' : 'This pay link was replaced'}
          </h1>
          <p className="bk-pay__lead">
            {view.state === 'paid'
              ? `${view.bookingCode} is paid for. Your ticket comes by SMS and in your booking.`
              : `A newer pay link was sent for ${view.bookingCode}. Use the latest one.`}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="bk-pay" aria-labelledby="bk-pay-title">
      <Band kind="UPI payment" />
      <div className="bk-pay__body">
        <p className="bk-pay__to">Pay {view.payee}</p>
        <h1 className="bk-pay__amount" id="bk-pay-title">
          {formatPaise(view.amountPaise)}
        </h1>
        <p className="bk-pay__for">
          for booking <span className="bk-pay__code">{view.bookingCode}</span>
        </p>

        {open ? (
          <>
            <a className="bk-btn bk-pay__go" href={view.uri}>
              Pay {formatPaise(view.amountPaise)} in your UPI app
            </a>
            <p className="bk-pay__time" data-low={left && !left.over && left.low ? true : undefined} role="timer" aria-live="off">
              {left ? `${left.text} left, ` : ''}seats kept until {formatIstTime(new Date(view.expiresAt))}
            </p>

            <div className="bk-pay__alt">
              {view.qr ? (
                <figure className="bk-pay__qr">
                  <span dangerouslySetInnerHTML={{ __html: view.qr }} />
                  <figcaption>Paying from another phone? Scan this.</figcaption>
                </figure>
              ) : null}
              <div className="bk-pay__vpa">
                <span className="bk-pay__label">Or pay to this UPI ID</span>
                <span className="bk-pay__vparow">
                  <span className="bk-pay__mono">{view.vpa}</span>
                  <button type="button" className="bk-pay__copy" onClick={copy}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </span>
                <span className="bk-pay__label">Write {view.bookingCode} in the note.</span>
              </div>
            </div>
          </>
        ) : (
          <p className="bk-pay__lead">
            The time to pay has run out, so the seats may have gone. If you already paid, send the screenshot below and {business} will check it.
          </p>
        )}

        <div className="bk-pay__proof">
          <h2 className="bk-pay__h2">Paid? Send the screenshot</h2>
          {sent ? (
            <p className="bk-pay__ok" role="status">
              Screenshot sent. {business} will check it and send your ticket.
            </p>
          ) : (
            <>
              <p className="bk-pay__lead">Send it here or in the chat. It holds your seats while it is checked.</p>
              <label className="bk-pay__file">
                <span className="bk-pay__filebtn" aria-busy={busy || undefined}>
                  {busy ? 'Sending…' : 'Choose the screenshot'}
                </span>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => send(e.target.files?.[0])} />
              </label>
            </>
          )}
          {err ? (
            <p className="bk-pay__err" role="alert">
              {err}
            </p>
          ) : null}
        </div>

        <p className="bk-pay__safe">
          <InfoIcon />
          <span>Enter your UPI PIN only in your UPI app, never on a call or in a chat.</span>
        </p>
      </div>
    </section>
  );
}
