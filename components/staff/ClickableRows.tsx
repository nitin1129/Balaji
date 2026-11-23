'use client';

import { useRouter } from 'next/navigation';

/* Lets a whole table row open its page (a row with data-href): a click anywhere on it, except on
   the links and buttons inside it, which keep doing their own thing. Ctrl or Cmd opens a new tab.
   Selecting text in a row does not open it. The row's own link stays the way in for the keyboard
   and screen readers; this only widens the target for a pointer. */

export default function ClickableRows({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  return (
    <div
      className="st-rowlinks"
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('a, button, input, select, textarea, label, summary')) return;
        const row = target.closest<HTMLElement>('tr[data-href]');
        const href = row?.dataset.href;
        if (!href) return;
        if (window.getSelection()?.toString()) return;
        if (event.metaKey || event.ctrlKey) {
          window.open(href, '_blank', 'noopener');
          return;
        }
        router.push(href);
      }}
    >
      {children}
    </div>
  );
}
