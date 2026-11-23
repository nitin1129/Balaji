'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeftIcon } from '@/components/icons';
import { NAV, backLink, type StaffSection } from './nav';

/* The back arrow above a staff page's title: one step up from where you are (bus_101 to Buses,
   Buses to Overview), worked out from the address so every page gets the same one. None on an
   area's home page. */

export default function BackLink() {
  const pathname = usePathname() ?? '/';
  const first = pathname.split('/')[1] ?? '';
  if (!(first in NAV)) return null;
  const back = backLink(first as StaffSection, pathname);
  if (!back) return null;
  return (
    <Link className="st-back" href={back.href}>
      <ArrowLeftIcon />
      <span>{back.label}</span>
    </Link>
  );
}
