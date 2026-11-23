'use client';

import { useEffect, useRef } from 'react';

/* The timeline's own sideways scroll (the page never scrolls sideways): on a narrow screen it opens
   at the first trip of the day picked rather than at midnight. Arrow keys scroll it once focused. */

export default function TimelineScroller({ startMin, label, children }: { startMin: number; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    // the lane of the day picked (phones hide the others), measured from the scroller's own start
    const lane = el.querySelector<HTMLElement>('.pl-row[data-selected] .pl-lane') ?? el.querySelector<HTMLElement>('.pl-lane');
    if (!lane || lane.offsetWidth === 0) return;
    const laneStart = lane.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    const x = laneStart + (Math.max(0, startMin - 60) / 1440) * lane.offsetWidth;
    // the day column stays put over the lane, so leave room for it
    const label = el.querySelector<HTMLElement>('.pl-row[data-selected] .pl-row__day')?.offsetWidth ?? 0;
    el.scrollLeft = Math.max(0, x - label);
  }, [startMin]);

  return (
    <div ref={ref} className="pl-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
