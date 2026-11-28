'use client';

import Link from 'next/link';
import { forwardRef } from 'react';
import { CalendarIcon, MenuIcon, RadioIcon } from '@/components/icons';
import Bell from './Bell';
import { currentNav, type StaffSection } from './nav';

type Props = {
  section: StaffSection;
  pathname: string;
  /** Today in India, e.g. "Sat, 21 Nov". */
  today: string;
  drawerOpen: boolean;
  onMenu: () => void;
};

/**
 * The bar above every staff page: the menu button (drawer screens only), where you are
 * ("Operations / Overview"; on a page inside a section the section's name links back to it),
 * today's date in India time and a quiet way back to the radio.
 */
const TopBar = forwardRef<HTMLButtonElement, Props>(function TopBar({ section, pathname, today, drawerOpen, onMenu }, menuRef) {
  const current = currentNav(section, pathname);
  // on a page inside a section (Staff > Suresh), the section's name leads back to its list
  const atItem = current !== null && (pathname.replace(/\/+$/, '') || '/') === current.item.href;

  return (
    <div className="st-top">
      <button
        ref={menuRef}
        className="st-iconbtn st-top__menu"
        type="button"
        onClick={onMenu}
        aria-controls="st-sidebar"
        aria-expanded={drawerOpen}
      >
        <MenuIcon />
        <span className="sr-only">Open menu</span>
      </button>

      {current ? (
        <nav className="st-crumbs" aria-label="Breadcrumb">
          <ol>
            <li className="st-crumbs__group">{current.group.label}</li>
            {atItem ? (
              <li aria-current="page">{current.item.label}</li>
            ) : (
              <li>
                <Link className="st-crumbs__link" href={current.item.href ?? '/'}>
                  {current.item.label}
                </Link>
              </li>
            )}
          </ol>
        </nav>
      ) : (
        <span className="st-crumbs" aria-hidden="true" />
      )}

      <div className="st-top__end">
        <Bell pathname={pathname} />
        <span className="st-top__date">
          <CalendarIcon />
          <time suppressHydrationWarning>{today}</time>
        </span>
        {/* a full page load: the radio has its own root layout and engines */}
        <a className="st-btn st-btn--ghost st-btn--sm st-top__radio" href="/radio">
          <RadioIcon />
          <span className="st-top__radio-label">View the radio</span>
        </a>
      </div>
    </div>
  );
});

export default TopBar;
