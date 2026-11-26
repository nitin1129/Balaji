'use client';

import { useEffect, useRef, useState } from 'react';

/* Under the ticket: Share (the phone's own share sheet, so WhatsApp and SMS are one tap away) and
   Print. Where the browser has no share sheet, the first button copies the link instead and says so
   in a short toast; where it cannot copy either, the link is shown, selected, to copy by hand. */

type Props = { url: string; code: string; business: string };

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the old way
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export default function ShareTicket({ url, code, business }: Props) {
  const [canShare, setCanShare] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const data = { title: `${business} ticket ${code}`, url };
    setCanShare(typeof navigator.share === 'function' && (typeof navigator.canShare !== 'function' || navigator.canShare(data)));
    return () => window.clearTimeout(timer.current);
  }, [url, code, business]);

  useEffect(() => {
    if (manual) linkRef.current?.select();
  }, [manual]);

  function say(text: string) {
    setToast(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2600);
  }

  async function share() {
    if (canShare) {
      try {
        await navigator.share({ title: `${business} ticket ${code}`, text: `Bus ticket ${code}`, url });
        return;
      } catch (error) {
        // closed the sheet: nothing to say. Anything else: copy instead.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    if (await copyText(url)) say('Link copied');
    else setManual(true);
  }

  return (
    <div className="bk-tp__acts">
      <div className="bk-tp__btns">
        <button type="button" className="bk-btn bk-tp__share" onClick={share}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            {canShare ? (
              <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6" />
            ) : (
              <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
            )}
          </svg>
          {canShare ? 'Share ticket' : 'Copy link'}
        </button>
        <button type="button" className="bk-btn bk-tp__print" onClick={() => window.print()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M7 8V3.5h10V8M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 5 8h14a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 19 17h-2M7 13.5h10v7H7Z" />
          </svg>
          Print
        </button>
      </div>
      {manual ? (
        <label className="bk-tp__manual">
          <span>Copy this link</span>
          <input ref={linkRef} readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        </label>
      ) : null}
      <p className="bk-tp__toast" role="status" aria-live="polite" data-on={toast ? true : undefined}>
        {toast ?? ''}
      </p>
    </div>
  );
}
