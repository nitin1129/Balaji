'use client';

import { useEffect, useState } from 'react';

/** Full screen: the whole page, bus and sky edge to edge. Press F as well. Hidden where the
 *  browser can't do it (iPhone Safari only allows video to go full screen). */
export default function FullscreenButton() {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);

  useEffect(() => {
    setCan(!!document.fullscreenEnabled);
    const sync = () => setOn(!!document.fullscreenElement);
    const key = (e: KeyboardEvent) => {
      if ((e.key === 'f' || e.key === 'F') && !(e.target as HTMLElement).closest('input, textarea, select')) toggle();
    };
    document.addEventListener('fullscreenchange', sync);
    addEventListener('keydown', key);
    return () => { document.removeEventListener('fullscreenchange', sync); removeEventListener('keydown', key); };
  }, []);

  function toggle() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }

  if (!can) return null;
  return (
    <button className="icon-btn fs-btn" type="button" onClick={toggle} aria-pressed={on} title={on ? 'Leave full screen (F)' : 'Full screen (F)'}>
      <span className="sr">{on ? 'Leave full screen' : 'Full screen'}</span>
      {on ? (
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      )}
    </button>
  );
}
