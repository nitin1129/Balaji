'use client';

import { carryParams } from '@/lib/domain/search-filters';

type Props = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  /** Another search (/search?from=&to=&date=), already carrying the filters the page was loaded with. */
  href: string;
  /** Keep the boarding and drop points too (only when the two cities stay the same). */
  points?: boolean;
};

/**
 * A link to another search (another date, or the other way) that takes the list's filters and sort
 * along. They change in the browser after the page loads, so the address is read just before the link
 * is used (pointer down, focus, click): a copied or middle-clicked link carries them too.
 */
export default function KeepLink({ href, points = true, ...rest }: Props) {
  function refresh(a: HTMLAnchorElement) {
    const url = new URL(href, window.location.origin);
    const carried = carryParams(window.location.search, { points });
    for (const key of ['ac', 'seat', 'time', 'max', 'bp', 'dp', 'single', 'avail', 'sort']) url.searchParams.delete(key);
    carried.forEach((value, key) => url.searchParams.append(key, value));
    a.href = url.pathname + url.search;
  }
  return (
    <a
      {...rest}
      href={href}
      onPointerDown={(e) => refresh(e.currentTarget)}
      onFocus={(e) => refresh(e.currentTarget)}
      onClick={(e) => refresh(e.currentTarget)}
    />
  );
}
