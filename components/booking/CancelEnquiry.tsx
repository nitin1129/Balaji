'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cancelEnquiryAction } from '@/lib/server/enquiry-actions';

/** "Cancel enquiry", asked again inline (never a pop-up), then done on the server and the page reloaded. */
export default function CancelEnquiry({ id }: { id: number }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const askRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  useEffect(() => {
    if (asking) askRef.current?.focus();
    else if (wasAsking.current) openRef.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  async function confirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const r = await cancelEnquiryAction(id);
      if (r.ok) {
        router.refresh();
        return;
      }
      if (r.signIn) {
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      setError(r.errors.form ?? 'Not cancelled. Try again in a minute.');
    } catch {
      setError('Not cancelled: we could not reach Bus Radio. Check your connection and try again.');
    }
    setPending(false);
  }

  return (
    <div className="bk-cx">
      {asking ? (
        <div className="bk-cx__ask" ref={askRef} tabIndex={-1} role="group" aria-labelledby="bk-cx-q">
          <p className="bk-cx__q" id="bk-cx-q">
            Cancel this enquiry?
          </p>
          <p className="bk-cx__x">Our team stops working on it. To travel after all, send a new enquiry from the bus’s page.</p>
          <div className="bk-cx__acts">
            <button type="button" className="bk-btn bk-btn--danger" onClick={confirm} aria-disabled={pending || undefined}>
              {pending ? 'Cancelling…' : 'Yes, cancel it'}
            </button>
            <button type="button" className="bk-btn bk-btn--line" onClick={() => setAsking(false)} disabled={pending}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="bk-btn bk-btn--line" ref={openRef} onClick={() => setAsking(true)}>
          Cancel enquiry
        </button>
      )}
      {error ? (
        <p className="bk-cx__msg" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
