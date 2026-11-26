'use client';

import Link from 'next/link';
import { forwardRef } from 'react';
import { CloseIcon, SignOutIcon } from '@/components/icons';
import { initials } from '@/lib/format';
import { roleTitle, type SessionUser } from '@/lib/roles';
import { signOutAction } from '@/lib/server/auth-actions';
import { clearOfflineCopies } from './conductor/OfflineReady';
import { useBadges } from './badges';
import NavBadge from './NavBadge';
import { NAV, currentNav, type StaffSection } from './nav';

const HOME_LABEL: Record<StaffSection, string> = {
  admin: 'Admin',
  team: 'Ticket team',
  conductor: 'Conductor',
  agent: 'Agent',
};

type Props = {
  user: SessionUser;
  section: StaffSection;
  pathname: string;
  /** Below 1024 px the sidebar is a drawer: these say whether it is open, and close it. */
  drawer: boolean;
  open: boolean;
  onClose: () => void;
};

/**
 * The dark staff sidebar: the wordmark, the area's pages in groups (pages not built yet are greyed,
 * tagged and not links), and who is signed in, with a Sign out icon button beside their name. In
 * drawer mode it is a modal dialog.
 */
/** Sign out; from the conductor area, first throw away the passenger lists kept for offline. */
async function signOutHere(section: StaffSection): Promise<void> {
  if (section === 'conductor') await clearOfflineCopies();
  await signOutAction();
}

const Sidebar = forwardRef<HTMLElement, Props>(function Sidebar({ user, section, pathname, drawer, open, onClose }, ref) {
  const current = currentNav(section, pathname);
  const badges = useBadges(pathname).nav;
  const homeHref = NAV[section][0]?.items[0]?.href ?? '/';
  const modal = drawer && open;

  return (
    <aside
      ref={ref}
      id="st-sidebar"
      className="st-side"
      data-open={open || undefined}
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-label={modal ? 'Menu' : undefined}
    >
      <div className="st-side__top">
        <Link className="st-brand" href={homeHref} aria-label={`Bus Radio Tickets, ${HOME_LABEL[section]} home`}>
          <span className="st-brand__mark wm wm--night">Bus Radio</span>
          <span className="st-brand__sub">Tickets</span>
        </Link>
        {drawer ? (
          <button className="st-iconbtn st-iconbtn--night" type="button" onClick={onClose} data-autofocus>
            <CloseIcon />
            <span className="sr-only">Close menu</span>
          </button>
        ) : null}
      </div>

      <nav className="st-nav" aria-label={HOME_LABEL[section]}>
        {NAV[section].map((group) => (
          <div className="st-nav__group" key={group.label}>
            <p className="st-nav__label" id={`st-nav-${group.label}`}>
              {group.label}
            </p>
            <ul className="st-nav__list" aria-labelledby={`st-nav-${group.label}`}>
              {group.items.map((item) => {
                const IconEl = item.icon;
                const isCurrent = current?.item.key === item.key;
                if (!item.href) {
                  return (
                    <li key={item.key}>
                      <span className="st-nav__item is-off">
                        <IconEl />
                        <span className="st-nav__text">{item.label}</span>
                        <span className="st-nav__tag">
                          <span className="sr-only">, </span>
                          {item.tag ?? 'Soon'}
                        </span>
                      </span>
                    </li>
                  );
                }
                return (
                  <li key={item.key}>
                    <Link className={`st-nav__item${isCurrent ? ' is-current' : ''}`} href={item.href} aria-current={isCurrent ? 'page' : undefined}>
                      <IconEl />
                      <span className="st-nav__text">{item.label}</span>
                      <NavBadge n={badges[item.key]} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="st-user">
        <span className="st-user__avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="st-user__who">
          <span className="st-user__name">{user.name}</span>
          <span className="st-user__role">{roleTitle(user.role)}</span>
        </span>
        <form action={() => signOutHere(section)} className="st-user__out">
          {/* the name is the button's label; the tooltip shows it to sighted users, so it is hidden from screen readers */}
          <button className="st-iconbtn st-iconbtn--night st-signout" type="submit" aria-label="Sign out">
            <SignOutIcon />
            <span className="st-tip" aria-hidden="true">
              Sign out
            </span>
          </button>
        </form>
      </div>
    </aside>
  );
});

export default Sidebar;
