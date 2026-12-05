'use client';

import { useEffect, useState } from 'react';
import DashCard from './DashCard';

/* The admin's view of the radio: how many people really have it open (or playing) right now, and
   the figure everyone else sees (that plus the time's 3-digit drift). Refreshes every 30 seconds. */

export default function RadioLiveCard({ real, shown }: { real: number; shown: number }) {
  const [n, setN] = useState({ real, shown });

  useEffect(() => {
    let alive = true;
    const read = () =>
      fetch('/api/radio/listeners', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive && d && typeof d.real === 'number') setN({ real: d.real, shown: d.count });
        })
        .catch(() => {});
    const t = setInterval(read, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const fmt = new Intl.NumberFormat('en-IN');
  return (
    <DashCard id="dsh-radio" title="On the radio now" meta="Live" link={{ href: '/radio', label: 'Open the radio' }}>
      <p className="dsh-radio">
        <b className="dsh-radio__real">{fmt.format(n.real)}</b>
        <span className="dsh-radio__label">{n.real === 1 ? 'person listening' : 'people listening'}</span>
      </p>
      <p className="dsh-radio__note">Visitors see {fmt.format(n.shown)}: the real count plus a number that changes with the time.</p>
    </DashCard>
  );
}
