'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { badgeText } from '@/lib/domain/chat';
import { useBadges } from '../badges';
import { NAV, currentNav, type NavKey, type StaffSection } from '../nav';

/* The conductor's and the agent's tabs at the foot of a phone screen, where the thumb already is.
   The same pages as the sidebar (NAV), with short names and the same live counts. Shown below
   1024 px only (field.css); the drawer stays for the profile and signing out. It steps aside
   while a desk's booking sheet or a chat's message box holds the bottom of the screen. */

const SHORT: Partial<Record<NavKey, string>> = {
  'my-trips': 'Trips',
  requests: 'Requests',
  payments: 'Payments',
};

export default function TabBar({ section }: { section: Extract<StaffSection, 'conductor' | 'agent'> }) {
  const pathname = usePathname() ?? '/';
  const badges = useBadges(pathname).nav;
  const current = currentNav(section, pathname)?.item.key;
  const items = NAV[section].flatMap((g) => g.items).filter((i) => i.href && i.tab !== false);

  return (
    <nav className="fa-tabs" aria-label="Tabs">
      <ul className="fa-tabs__list" style={{ '--fa-tabs-n': items.length } as React.CSSProperties}>
        {items.map((item) => {
          const Icon = item.icon;
          const n = badges[item.key] ?? 0;
          const here = current === item.key;
          return (
            <li key={item.key}>
              <Link className="fa-tab" href={item.href!} aria-current={here ? 'page' : undefined}>
                <span className="fa-tab__icon">
                  <Icon />
                  {n > 0 ? (
                    <span className="fa-tab__count" aria-hidden="true">
                      {badgeText(n)}
                    </span>
                  ) : null}
                </span>
                <span className="fa-tab__label">{SHORT[item.key] ?? item.label}</span>
                {n > 0 ? <span className="sr-only">, {n} waiting</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
