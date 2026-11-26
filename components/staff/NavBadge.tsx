'use client';

import '@/styles/staff/notices.css';
import { badgeText } from '@/lib/domain/chat';

/**
 * The count beside a sidebar item ("3"), capped at "9+". Screen readers hear ", 3 waiting" as part
 * of the link's name; nothing is shown at 0.
 */
export default function NavBadge({ n }: { n: number | undefined }) {
  if (!n || n <= 0) return null;
  return (
    <>
      <span className="st-navbadge" aria-hidden="true">
        {badgeText(n)}
      </span>
      <span className="sr-only">, {n} waiting</span>
    </>
  );
}
