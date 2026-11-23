'use client';

import { useEffect, useRef, useState } from 'react';

/* The jump links under a view page's header (Details, Documents, Photo...): they stay under the top
   bar while the page scrolls and mark the section in view. Plain in-page links, so every section
   stays on the page (and every form keeps what was typed); the browser's own find still works. */

export default function SectionNav({ items, label = 'On this page' }: { items: { id: string; label: string }[]; label?: string }) {
  const [current, setCurrent] = useState(items[0]?.id ?? '');
  // after a click, the clicked link stays marked while the page glides there
  const heldUntil = useRef(0);

  useEffect(() => {
    const targets = items.map((i) => document.getElementById(i.id)).filter((el): el is HTMLElement => el !== null);
    if (targets.length === 0) return;
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        if (Date.now() < heldUntil.current) return;
        // the first section, in page order, that is in the band under the bars
        const first = items.find((i) => seen.get(i.id));
        if (first) setCurrent(first.id);
      },
      { rootMargin: '-120px 0px -55% 0px' },
    );
    for (const t of targets) observer.observe(t);
    return () => observer.disconnect();
  }, [items]);

  return (
    <nav className="pf-nav" aria-label={label}>
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} aria-current={current === i.id ? 'location' : undefined} onClick={() => {
                heldUntil.current = Date.now() + 1200;
                setCurrent(i.id);
              }}>
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
