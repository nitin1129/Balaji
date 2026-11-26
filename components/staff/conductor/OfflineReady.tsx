'use client';

import { useEffect, useState } from 'react';
import { CheckIcon, InfoIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';

/* Keeps the conductor's passenger list on the phone for the road. A small service worker
   (public/conductor-sw.js, scoped to /conductor/) answers this page network first and from its copy
   when there is no signal. On every visit the page asks it to save the page and the files it loaded,
   and says "Saved for offline at 9:41 PM" once it has. Opened from that copy, the page says so:
   "Offline. This is the list saved at 9:12 PM." Signing out clears the copy (clearOfflineCopies). */

const SW_URL = '/conductor-sw.js';
const SCOPE = '/conductor/';
const CACHE_PREFIX = 'br-conductor';
/** A list older than this when it opens came from the saved copy, not the network. */
const STALE_MS = 90_000;

type State = { kind: 'idle' } | { kind: 'saved'; at: Date } | { kind: 'unsupported' };

function assetsOnPage(): string[] {
  const urls = new Set<string>();
  for (const e of performance.getEntriesByType('resource')) {
    try {
      const u = new URL(e.name);
      if (u.origin === location.origin && u.pathname.startsWith('/_next/static/')) urls.add(u.pathname + u.search);
    } catch {
      // not a url we keep
    }
  }
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href^="/"]').forEach((l) => urls.add(l.getAttribute('href')!));
  document.querySelectorAll<HTMLScriptElement>('script[src^="/"]').forEach((s) => urls.add(s.getAttribute('src')!));
  return [...urls];
}

/** Ask the worker to save this page and its files; resolves true once it has. */
async function saveCopy(): Promise<boolean> {
  const reg = await navigator.serviceWorker.register(SW_URL, { scope: SCOPE });
  await navigator.serviceWorker.ready;
  const worker = reg.active ?? reg.waiting ?? reg.installing;
  if (!worker) return false;
  return new Promise<boolean>((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(false), 15_000);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(Boolean((event.data as { ok?: boolean })?.ok));
    };
    worker.postMessage({ type: 'save', url: location.pathname, assets: assetsOnPage() }, [channel.port2]);
  });
}

/**
 * Throw away every offline copy and the worker itself: names and phone numbers must not stay on a
 * phone that is handed over. Never blocks signing out for more than a second and a half.
 */
export async function clearOfflineCopies(): Promise<void> {
  const work = (async () => {
    if (typeof window === 'undefined') return;
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX)).map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.filter((r) => new URL(r.scope).pathname.startsWith(SCOPE)).map((r) => r.unregister()));
    }
  })().catch(() => {});
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 1500))]);
}

export default function OfflineReady({ savedAt }: { savedAt: string }) {
  const listAt = new Date(savedAt);
  const [online, setOnline] = useState(true);
  const [stale, setStale] = useState(false);
  const [state, setState] = useState<State>({ kind: 'idle' });

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    setStale(Date.now() - new Date(savedAt).getTime() > STALE_MS);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, [savedAt]);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('caches' in window) || !window.isSecureContext) {
      setState({ kind: 'unsupported' });
      return;
    }
    if (!navigator.onLine) return;
    let live = true;
    saveCopy()
      .then((ok) => {
        if (live && ok) setState({ kind: 'saved', at: new Date() });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!online || stale) {
    return (
      <div className="pl-off" role="status">
        <InfoIcon />
        <p>
          <strong>{online ? 'Saved copy.' : 'Offline.'}</strong> This is the list saved at {formatIstTime(listAt)}
          {istDateKey(listAt) === istDateKey(new Date()) ? '' : `, ${formatIstDate(listAt)}`}. {online ? 'Reload for the latest.' : 'It updates when the signal is back.'}
        </p>
      </div>
    );
  }
  if (state.kind === 'saved') {
    return (
      <p className="pl-saved" role="status">
        <CheckIcon />
        Saved for offline at {formatIstTime(state.at)}
      </p>
    );
  }
  if (state.kind === 'unsupported') {
    return <p className="pl-saved pl-saved--no">This browser can’t keep the list for offline. Keep this page open before you lose signal.</p>;
  }
  return <p className="pl-saved pl-saved--wait" aria-hidden="true">Saving for offline…</p>;
}
