'use client';

import { useEffect, useState } from 'react';
import { ClockIcon } from '@/components/icons';
import { windowLeft } from '@/lib/domain/queue';

/* How long the agents have before an enquiry goes to the ticket team, ticking every 15 seconds.
   Under 3 minutes it turns red; at zero it says the team has it. Text only, no motion. */

export default function Countdown({ until, from }: { until: string; from: string }) {
  const end = new Date(until);
  // the first paint uses the server's time, so the page hydrates without a jump
  const [now, setNow] = useState<Date>(() => new Date(from));
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 15_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(t);
    };
  }, []);
  const left = windowLeft(end, now);
  const low = end.getTime() - now.getTime() < 3 * 60_000;
  return (
    <span className="ag-clock" data-low={left && low ? true : undefined} data-gone={left ? undefined : true}>
      <ClockIcon />
      {left ?? 'Gone to the team'}
    </span>
  );
}
